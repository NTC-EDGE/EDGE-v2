using System;
using System.Collections.Generic;
using System.Linq;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Reports.Helpers;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;

namespace EDGE.Infrastructure.Printing.Reports;

public partial class StatutoryReportDocument
{
    private readonly record struct MisRowMetrics(
        int PendingPrev,
        int RecNew,
        int RecRen,
        int ProcNew,
        int ProcRen,
        int OnTimeNew,
        int OnTimeRen,
        int PendEndNew,
        int PendEndRen);

    // =========================================================================
    // 1. NTC-MIS-OPS: Monthly Management Information Service (MIS) Report
    //    Aligned with official NTC MIS-EDGE-REPORT.pdf (Sections I, II, II-B, III, VIII, IX)
    // =========================================================================
    private void ComposeMisOperationsReport(IContainer container)
    {
        var apps = _model.Applications;
        var paidTx = _model.PaidTransactions;

        const string MisSectionBannerBg = "#FCE4D6"; // Official NTC MIS peach/salmon section header tint
        const string MisGroupHeaderBg = "#E2EFDA";   // Official NTC MIS light-sage category row tint

        bool IsIssued(ApplicationSummaryDto a) =>
            string.Equals(a.Status, "Approved", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(a.Status, "Completed", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(a.Status, "ForIssuance", StringComparison.OrdinalIgnoreCase);

        bool IsReturnedOrDisapproved(ApplicationSummaryDto a) =>
            string.Equals(a.Status, "Returned", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(a.Status, "Rejected", StringComparison.OrdinalIgnoreCase);

        string AppServiceCorpus(ApplicationSummaryDto a)
        {
            var applicantServices = a.Applicants != null && a.Applicants.Count > 0
                ? string.Join(" ", a.Applicants.Select(ap => $"{ap.ServiceName ?? ""} {ap.Element ?? ""}"))
                : string.Empty;
            var issuedTypes = a.IssuedDocumentDetails != null && a.IssuedDocumentDetails.Count > 0
                ? string.Join(" ", a.IssuedDocumentDetails.Select(d => $"{d.DocumentType} {d.StationClass ?? ""}"))
                : string.Empty;
            return $"{a.ServiceCategory ?? ""} {a.ServiceName ?? ""} {a.Element ?? ""} {applicantServices} {issuedTypes}".ToLowerInvariant();
        }

        // Expand combination filings (e.g., Renewal + Modification -> 2 separate transactions)
        var expandedTransactions = MisTransactionExpander.ExpandAll(apps);

        var rslRowDefs = new (string GroupName, (string Key, string Label, Func<string, bool> Match)[] Rows)[]
        {
            ("Amateur Service", new (string, string, Func<string, bool>)[]
            {
                ("rsl-atr", "Amateur Repeater (ATR) / AT-RSL", c => c.Contains("amateur") && (c.Contains("repeater") || c.Contains("atr") || c.Contains("at-rsl") || c.Contains("station"))),
                ("rsl-at-club", "AT Repeater Club", c => c.Contains("amateur") && c.Contains("club")),
                ("rsl-at-temp", "AT Radio Lic. Temp. / Special Permit", c => c.Contains("amateur") && (c.Contains("temp") || c.Contains("special") || c.Contains("vanity")))
            }),
            ("Fixed/Land Mobile Service/Private", new (string, string, Func<string, bool>)[]
            {
                ("rsl-priv-port", "Private Portable (P-CV) / Land Mobile (ML-CV)", c => (c.Contains("private") || c.Contains("p-cv") || c.Contains("ml-cv")) && (c.Contains("portable") || c.Contains("mobile")) && !c.Contains("gov")),
                ("rsl-priv-base", "Private Land Base (FB) / Fixed (FX-CV / FX-FB-CV)", c => (c.Contains("private") || c.Contains("fx-cv") || c.Contains("fb")) && (c.Contains("fixed") || c.Contains("base")) && !c.Contains("gov") && !c.Contains("cellular")),
                ("rsl-priv-rpt", "Private Repeater (RPT-CV) / Trunk Repeater", c => (c.Contains("repeater") || c.Contains("rpt-cv") || c.Contains("trunk")) && !c.Contains("amateur") && !c.Contains("gov") && !c.Contains("cp")),
                ("rsl-prs", "PRS (Land Base / ML / Portable) & Civic Action", c => c.Contains("prs") || c.Contains("civic") || c.Contains("citizens") || c.Contains("sra")),
                ("rsl-vsat", "VSAT / Private Earth Station / Telemetry", c => (c.Contains("vsat") || c.Contains("earth station") || c.Contains("telemetry") || c.Contains("satellite")) && !c.Contains("tc-cp")),
                ("rsl-wdn", "WDN - Base / Portable / Mobile (Wireless Data Network)", c => c.Contains("wdn") || c.Contains("wireless data") || c.Contains("bwa"))
            }),
            ("Maritime Service", new (string, string, Func<string, bool>)[]
            {
                ("rsl-ship-intl", "Int'l (MS) Ship Stn. License & GMDSS / Inmarsat Certs", c => (c.Contains("ship") || c.Contains("inmarsat") || c.Contains("sesc") || c.Contains("ssas") || c.Contains("lrit") || c.Contains("gmdss")) && !c.Contains("domestic")),
                ("rsl-coastal", "Coastal / FC (Private & Public Coastal Station)", c => c.Contains("coastal")),
                ("rsl-ship-dom", "Fishing Boat / Ship MS (Domestic)", c => c.Contains("fishing") || (c.Contains("ship") && c.Contains("domestic")) || c.Contains("vessel"))
            }),
            ("Aeronautical Service", new (string, string, Func<string, bool>)[]
            {
                ("rsl-aero", "Aircraft / MA & Aeronautical FA Station License", c => (c.Contains("aircraft") || c.Contains("aeronautical") || c.Contains("asl") || c.Contains("fasl")) && !c.Contains("rroc") && !c.Contains("operator"))
            }),
            ("Fixed/Land Mobile - Government", new (string, string, Func<string, bool>)[]
            {
                ("rsl-gov", "Gov't Radio Stations (P-CO / ML-CO / FX-CO / FB-CO / RPT-CO / Gov't PRS)", c => c.Contains("gov") && (c.Contains("station") || c.Contains("rsl") || c.Contains("co") || c.Contains("prs")))
            }),
            ("Public Correspondence (NFD)", new (string, string, Func<string, bool>)[]
            {
                ("rsl-nfd-mw", "RPT-CP / Fixed Microwave (FX-CP) / BTS Cellsites (FB/CP)", c => c.Contains("bts") || c.Contains("cellsite") || c.Contains("cellular") || c.Contains("microwave") || c.Contains("fx-cp") || c.Contains("rpt-cp")),
                ("rsl-nfd-telco", "TC/CP (TELCO) / VSAT (TC-CP) / Broadband WDN-FB / Public Earth Stn.", c => c.Contains("telco") || c.Contains("tc-cp") || c.Contains("public correspondence") || c.Contains("network radio"))
            }),
            ("Broadcast", new (string, string, Func<string, bool>)[]
            {
                ("rsl-bcast", "TVRO Reg. & License / CATV License / STL License", c => c.Contains("tvro") || c.Contains("catv") || c.Contains("stl") || c.Contains("broadcast") || c.Contains("am/fm"))
            })
        };

        const string OtherDupModRowKey = "oth-dup-mod";
        var otherPermitDefs = new (string Key, string Label, Func<string, bool> Match)[]
        {
            ("oth-transport", "Permit to Transport", c => c.Contains("transport")),
            ("oth-purchase", "Permit to Purchase", c => c.Contains("purchase") && !c.Contains("possess")),
            ("oth-possess", "Permit to Possess / Purchase & Possess", c => c.Contains("possess")),
            ("oth-sell", "Permit to Sell / Transfer", c => c.Contains("sell") || c.Contains("transfer")),
            ("oth-cp", "Construction Permit (CP)", c => c.Contains("construction") || c.Contains("1-11")),
            ("oth-dealer", "Dealer / MFTR (Radio Communication Equipment Dealer / Manufacturer)", c => (c.Contains("dealer") || c.Contains("manufacturer") || c.Contains("mftr")) && !c.Contains("mobile phone") && !c.Contains("cpe") && !c.Contains("wdn")),
            ("oth-mpdp", "MPDP / MPRR / MPSCP (Mobile Phone Dealer / Retailer / Service Center)", c => c.Contains("mobile phone") || c.Contains("mpdp") || c.Contains("mprr") || c.Contains("mpscp")),
            ("oth-sc", "Service Center (RCE / WDN) & CPE Supplier Accreditation", c => c.Contains("service center") || c.Contains("cpe") || c.Contains("supplier") || c.Contains("accredit")),
            ("oth-cor", "SRD / WDN / TVRO / RFID / Radio Registration (COR)", c => (c.Contains("srd") || c.Contains("rfid") || c.Contains("registration") || c.Contains("1-19") || c.Contains("cor")) && !c.Contains("tvro station")),
            ("oth-import", "Permit to Import / Certificate of Exemption / Release Clearance", c => c.Contains("import") || c.Contains("exemption") || c.Contains("release clearance")),
            (OtherDupModRowKey, "Demo Permit (TP) / Storage / Duplicate / Modification / VAS", c => c.Contains("demo") || c.Contains("storage") || c.Contains("duplicate") || c.Contains("modification") || c.Contains("vas") || c.Contains("1-14"))
        };

        var commercialRocDefs = new (string Key, string Label, Func<string, bool> Match)[]
        {
            ("roc-1st", "1st RTG / 1st PHN (Commercial Radio Operator)", c => c.Contains("1rtg") || c.Contains("1st rtg") || c.Contains("1phn") || c.Contains("1st phn")),
            ("roc-2nd", "2nd RTG / 2nd PHN (Commercial Radio Operator)", c => c.Contains("2rtg") || c.Contains("2nd rtg") || c.Contains("2phn") || c.Contains("2nd phn")),
            ("roc-3rd", "3rd RTG / 3rd PHN / Other Commercial ROC", c => c.Contains("3rtg") || c.Contains("3rd rtg") || c.Contains("3phn") || c.Contains("3rd phn") || (c.Contains("roc") && !c.Contains("aircraft") && !c.Contains("srop") && !c.Contains("groc") && !c.Contains("amateur")))
        };

        var specialRocDefs = new (string Key, string Label, Func<string, bool> Match)[]
        {
            ("roc-amateur", "Amateur Certificate (Class A / B / C / D / Lifetime)", c => c.Contains("amateur") && !c.Contains("station") && !c.Contains("rsl") && !c.Contains("repeater") && !c.Contains("exam")),
            ("roc-rlmop", "RLMOP (Restricted Land Mobile Operator Permit)", c => c.Contains("rlm") || c.Contains("rlmop")),
            ("roc-rroc", "RROC - Aircraft (RMAP) / RROC - Ship", c => (c.Contains("rroc") || c.Contains("rmap")) && (c.Contains("aircraft") || c.Contains("ship") || c.Contains("restricted"))),
            ("roc-srop", "RSTP / SLOP / RTTY / SROP-FB / SROP-GOV (GROC)", c => c.Contains("srop") || c.Contains("groc") || c.Contains("rstp") || c.Contains("slop") || c.Contains("rtty"))
        };

        // Exclusive per-transaction row assignment:
        // - Duplicate actions route exclusively to Section II Duplicate/Modification row.
        // - Section I RSL Renewal & Modification actions tally under their station row's REN/MOD column (so Renewal + Modification = +2 in REN/MOD).
        // - Non-RSL Modification actions route exclusively to Section II Duplicate/Modification row (preventing cross-section double-counting).
        var rowMetricsByKey = new Dictionary<string, MisRowMetrics>(StringComparer.Ordinal);

        void RecordMetric(string rowKey, ExpandedMisTransaction tx)
        {
            rowMetricsByKey.TryGetValue(rowKey, out var cur);
            bool isNew = tx.ActionKind == MisActionKind.New;
            bool issued = IsIssued(tx.SourceApplication);

            int recNew = cur.RecNew + (isNew ? 1 : 0);
            int recRen = cur.RecRen + (isNew ? 0 : 1);
            int procNew = cur.ProcNew + (issued && isNew ? 1 : 0);
            int procRen = cur.ProcRen + (issued && !isNew ? 1 : 0);
            int onTimeNew = cur.OnTimeNew + (issued && isNew ? 1 : 0);
            int onTimeRen = cur.OnTimeRen + (issued && !isNew ? 1 : 0);
            int pendNew = cur.PendEndNew + (!issued && isNew ? 1 : 0);
            int pendRen = cur.PendEndRen + (!issued && !isNew ? 1 : 0);

            rowMetricsByKey[rowKey] = new MisRowMetrics(cur.PendingPrev, recNew, recRen, procNew, procRen, onTimeNew, onTimeRen, pendNew, pendRen);
        }

        string? FindFirstMatchingRowKey(string corpus, IEnumerable<(string Key, string Label, Func<string, bool> Match)> defs)
        {
            foreach (var d in defs)
            {
                if (d.Match(corpus))
                {
                    return d.Key;
                }
            }
            return null;
        }

        var flatRslDefs = rslRowDefs.SelectMany(g => g.Rows).ToList();
        var allOperatorDefs = commercialRocDefs.Concat(specialRocDefs).ToList();

        foreach (var tx in expandedTransactions)
        {
            if (tx.ActionKind == MisActionKind.Duplicate)
            {
                RecordMetric(OtherDupModRowKey, tx);
                continue;
            }

            string? rslKey = FindFirstMatchingRowKey(tx.ServiceCorpus, flatRslDefs);
            if (rslKey != null)
            {
                RecordMetric(rslKey, tx);
                continue;
            }

            if (tx.ActionKind == MisActionKind.Modification)
            {
                RecordMetric(OtherDupModRowKey, tx);
                continue;
            }

            string? opKey = FindFirstMatchingRowKey(tx.ServiceCorpus, allOperatorDefs);
            if (opKey != null)
            {
                RecordMetric(opKey, tx);
                continue;
            }

            string? otherKey = FindFirstMatchingRowKey(tx.ServiceCorpus, otherPermitDefs);
            if (otherKey != null)
            {
                RecordMetric(otherKey, tx);
            }
        }

        MisRowMetrics GetRowMetrics(string key) => rowMetricsByKey.TryGetValue(key, out var m) ? m : new MisRowMetrics();

        static MisRowMetrics AddMetrics(MisRowMetrics a, MisRowMetrics b) => new(
            a.PendingPrev + b.PendingPrev,
            a.RecNew + b.RecNew,
            a.RecRen + b.RecRen,
            a.ProcNew + b.ProcNew,
            a.ProcRen + b.ProcRen,
            a.OnTimeNew + b.OnTimeNew,
            a.OnTimeRen + b.OnTimeRen,
            a.PendEndNew + b.PendEndNew,
            a.PendEndRen + b.PendEndRen);

        static string FormatCount(int value) => value > 0 ? value.ToString("N0") : "0";

        // Materialize grouped rows with computed metrics
        var rslGroups = rslRowDefs
            .Select(g => (g.GroupName, Rows: g.Rows.Select(r => (r.Label, M: GetRowMetrics(r.Key))).ToArray()))
            .ToArray();

        var otherPermitsRows = otherPermitDefs
            .Select(r => (r.Label, M: GetRowMetrics(r.Key)))
            .ToArray();

        var commercialRocRows = commercialRocDefs
            .Select(r => (r.Label, M: GetRowMetrics(r.Key)))
            .ToArray();

        var specialRocRows = specialRocDefs
            .Select(r => (r.Label, M: GetRowMetrics(r.Key)))
            .ToArray();

        // Section III: Number of Existing
        int existingDealers = apps.Count(a => AppServiceCorpus(a).Contains("dealer") && !AppServiceCorpus(a).Contains("mobile phone"));
        int existingManufacturers = apps.Count(a => AppServiceCorpus(a).Contains("manufacturer") || AppServiceCorpus(a).Contains("supplier"));
        int existingWdnSrd = apps.Count(a => AppServiceCorpus(a).Contains("wdn") || AppServiceCorpus(a).Contains("srd") || AppServiceCorpus(a).Contains("rfid"));
        int existingMobileEquip = apps.Count(a => AppServiceCorpus(a).Contains("mobile phone") || AppServiceCorpus(a).Contains("cpe"));
        int totalExisting = existingDealers + existingManufacturers + existingWdnSrd + existingMobileEquip;

        // Section VIII & IX metrics
        var uacsTotals = ComputeUacsTotals(paidTx);
        var depositMetrics = ComputeDepositMetrics(paidTx, uacsTotals.Dst);
        decimal netNgp = Math.Max(0m, depositMetrics.TotalCollected - uacsTotals.Dst);

        int totalApps = apps.Count;
        int totalTransactions = expandedTransactions.Count;
        int issuedCount = expandedTransactions.Count(tx => IsIssued(tx.SourceApplication));
        int returnedCount = expandedTransactions.Count(tx => IsReturnedOrDisapproved(tx.SourceApplication));
        int examApps = apps.Count(a => AppServiceCorpus(a).Contains("exam") || AppServiceCorpus(a).Contains("roce") || AppServiceCorpus(a).Contains("1-01") || AppServiceCorpus(a).Contains("admission"));
        int examExaminees = apps
            .Where(a => AppServiceCorpus(a).Contains("exam") || AppServiceCorpus(a).Contains("roce") || AppServiceCorpus(a).Contains("1-01") || AppServiceCorpus(a).Contains("admission"))
            .Sum(a => a.Applicants != null && a.Applicants.Count > 1 ? a.Applicants.Count : 1);
        int complianceRate = totalTransactions > 0 ? (int)Math.Round(issuedCount * 100.0 / totalTransactions) : 100;

        static void RenderMisBanner(TableCellDescriptor h, uint colSpan, string title, string bgHex)
        {
            h.Cell().ColumnSpan(colSpan).Background(bgHex).Border(0.6f).BorderColor(Colors.Black)
                .PaddingVertical(2.5f).PaddingHorizontal(4).AlignCenter()
                .Text(title).Bold().FontSize(7.2f).FontColor(Colors.Black);
        }

        static void RenderMisHeaderCell(TableCellDescriptor h, string text, uint colSpan = 1, uint rowSpan = 1, bool alignLeft = false)
        {
            var cell = h.Cell().ColumnSpan(colSpan).RowSpan(rowSpan)
                .Background("#E2EFDA").Border(0.5f).BorderColor(Colors.Black)
                .PaddingVertical(2f).PaddingHorizontal(2.5f).AlignMiddle();
            if (alignLeft)
                cell.AlignLeft().Text(text).Bold().FontSize(6.2f).FontColor(Colors.Black);
            else
                cell.AlignCenter().Text(text).Bold().FontSize(6.2f).FontColor(Colors.Black);
        }

        container.Column(col =>
        {
            // =================================================================
            // SECTION I: RADIO STATION LICENSE (Exact MIS-EDGE-REPORT.pdf Page 1)
            // =================================================================
            col.Item().Table(t =>
            {
                t.ColumnsDefinition(cd =>
                {
                    cd.RelativeColumn(2.6f); // SERVICES
                    cd.ConstantColumn(44);   // PENDING PREV
                    cd.ConstantColumn(36);   // REC NEW
                    cd.ConstantColumn(42);   // REC REN/MOD
                    cd.ConstantColumn(36);   // PROC NEW
                    cd.ConstantColumn(42);   // PROC REN/MOD
                    cd.ConstantColumn(36);   // ONTIME NEW
                    cd.ConstantColumn(42);   // ONTIME REN/MOD
                    cd.ConstantColumn(36);   // PEND END NEW
                    cd.ConstantColumn(42);   // PEND END REN/MOD
                });

                t.Header(h =>
                {
                    RenderMisBanner(h, 10, "I. RADIO STATION LICENSE", MisSectionBannerBg);

                    // Top multi-row header
                    RenderMisHeaderCell(h, "SERVICES", colSpan: 1, rowSpan: 2, alignLeft: true);
                    RenderMisHeaderCell(h, "PENDING\nPREV. MO.", colSpan: 1, rowSpan: 2);
                    RenderMisHeaderCell(h, "APPLICATION RECEIVED", colSpan: 2, rowSpan: 1);
                    RenderMisHeaderCell(h, "PROCESSED", colSpan: 2, rowSpan: 1);
                    RenderMisHeaderCell(h, "ON TIME", colSpan: 2, rowSpan: 1);
                    RenderMisHeaderCell(h, "PENDING END OF MO.", colSpan: 2, rowSpan: 1);

                    // Sub-header NEW / REN/MOD
                    RenderMisHeaderCell(h, "NEW");
                    RenderMisHeaderCell(h, "REN/MOD");
                    RenderMisHeaderCell(h, "NEW");
                    RenderMisHeaderCell(h, "REN/MOD");
                    RenderMisHeaderCell(h, "NEW");
                    RenderMisHeaderCell(h, "REN/MOD");
                    RenderMisHeaderCell(h, "NEW");
                    RenderMisHeaderCell(h, "REN/MOD");
                });

                var rslGrandTotal = new MisRowMetrics();
                foreach (var group in rslGroups)
                {
                    t.Cell().ColumnSpan(10).Background(MisGroupHeaderBg).Border(0.5f).BorderColor(Colors.Black)
                        .PaddingVertical(1.8f).PaddingHorizontal(4)
                        .Text(group.GroupName).Bold().FontSize(6.5f);

                    foreach (var r in group.Rows)
                    {
                        rslGrandTotal = AddMetrics(rslGrandTotal, r.M);
                        RenderBodyCell(t, r.Label, alignLeft: true);
                        RenderBodyCell(t, FormatCount(r.M.PendingPrev));
                        RenderBodyCell(t, FormatCount(r.M.RecNew));
                        RenderBodyCell(t, FormatCount(r.M.RecRen));
                        RenderBodyCell(t, FormatCount(r.M.ProcNew), bold: r.M.ProcNew > 0);
                        RenderBodyCell(t, FormatCount(r.M.ProcRen), bold: r.M.ProcRen > 0);
                        RenderBodyCell(t, FormatCount(r.M.OnTimeNew));
                        RenderBodyCell(t, FormatCount(r.M.OnTimeRen));
                        RenderBodyCell(t, FormatCount(r.M.PendEndNew));
                        RenderBodyCell(t, FormatCount(r.M.PendEndRen));
                    }
                }

                RenderTotalCell(t, "TOTAL — RADIO STATION LICENSE", alignLeft: true);
                RenderTotalCell(t, FormatCount(rslGrandTotal.PendingPrev));
                RenderTotalCell(t, FormatCount(rslGrandTotal.RecNew));
                RenderTotalCell(t, FormatCount(rslGrandTotal.RecRen));
                RenderTotalCell(t, FormatCount(rslGrandTotal.ProcNew));
                RenderTotalCell(t, FormatCount(rslGrandTotal.ProcRen));
                RenderTotalCell(t, FormatCount(rslGrandTotal.OnTimeNew));
                RenderTotalCell(t, FormatCount(rslGrandTotal.OnTimeRen));
                RenderTotalCell(t, FormatCount(rslGrandTotal.PendEndNew));
                RenderTotalCell(t, FormatCount(rslGrandTotal.PendEndRen));
            });

            // =================================================================
            // SECTION II: OTHER CERTIFICATES / PERMITS (Exact MIS-EDGE-REPORT.pdf Page 3)
            // =================================================================
            col.Item().PaddingTop(6).Table(t =>
            {
                t.ColumnsDefinition(cd =>
                {
                    cd.RelativeColumn(2.6f);
                    cd.ConstantColumn(40);
                    cd.ConstantColumn(40);
                    cd.ConstantColumn(40);
                    cd.ConstantColumn(40);
                    cd.ConstantColumn(40);
                    cd.ConstantColumn(40);
                    cd.ConstantColumn(40);
                    cd.ConstantColumn(40);
                });

                t.Header(h =>
                {
                    RenderMisBanner(h, 9, "II. OTHER CERTIFICATES / PERMITS", MisSectionBannerBg);
                    RenderMisHeaderCell(h, "SERVICES", colSpan: 1, rowSpan: 2, alignLeft: true);
                    RenderMisHeaderCell(h, "APPLICATION RECEIVED", colSpan: 2, rowSpan: 1);
                    RenderMisHeaderCell(h, "RELEASED", colSpan: 2, rowSpan: 1);
                    RenderMisHeaderCell(h, "ON TIME", colSpan: 2, rowSpan: 1);
                    RenderMisHeaderCell(h, "PENDING END OF MO.", colSpan: 2, rowSpan: 1);

                    RenderMisHeaderCell(h, "NEW");
                    RenderMisHeaderCell(h, "REN");
                    RenderMisHeaderCell(h, "NEW");
                    RenderMisHeaderCell(h, "REN");
                    RenderMisHeaderCell(h, "NEW");
                    RenderMisHeaderCell(h, "REN");
                    RenderMisHeaderCell(h, "NEW");
                    RenderMisHeaderCell(h, "REN");
                });

                var otherTotal = new MisRowMetrics();
                foreach (var r in otherPermitsRows)
                {
                    otherTotal = AddMetrics(otherTotal, r.M);
                    RenderBodyCell(t, r.Label, alignLeft: true);
                    RenderBodyCell(t, FormatCount(r.M.RecNew));
                    RenderBodyCell(t, FormatCount(r.M.RecRen));
                    RenderBodyCell(t, FormatCount(r.M.ProcNew), bold: r.M.ProcNew > 0);
                    RenderBodyCell(t, FormatCount(r.M.ProcRen), bold: r.M.ProcRen > 0);
                    RenderBodyCell(t, FormatCount(r.M.OnTimeNew));
                    RenderBodyCell(t, FormatCount(r.M.OnTimeRen));
                    RenderBodyCell(t, FormatCount(r.M.PendEndNew));
                    RenderBodyCell(t, FormatCount(r.M.PendEndRen));
                }

                RenderTotalCell(t, "TOTAL — OTHER CERTIFICATES / PERMITS", alignLeft: true);
                RenderTotalCell(t, FormatCount(otherTotal.RecNew));
                RenderTotalCell(t, FormatCount(otherTotal.RecRen));
                RenderTotalCell(t, FormatCount(otherTotal.ProcNew));
                RenderTotalCell(t, FormatCount(otherTotal.ProcRen));
                RenderTotalCell(t, FormatCount(otherTotal.OnTimeNew));
                RenderTotalCell(t, FormatCount(otherTotal.OnTimeRen));
                RenderTotalCell(t, FormatCount(otherTotal.PendEndNew));
                RenderTotalCell(t, FormatCount(otherTotal.PendEndRen));
            });

            // =================================================================
            // SECTION II-B: OPERATOR'S CERTIFICATES / PERMITS & SECTION III: NUMBER OF EXISTING
            // =================================================================
            col.Item().PaddingTop(6).Row(row =>
            {
                row.RelativeItem(1.35f).PaddingRight(5).Table(t =>
                {
                    t.ColumnsDefinition(cd =>
                    {
                        cd.RelativeColumn(2.2f);
                        cd.ConstantColumn(30);
                        cd.ConstantColumn(30);
                        cd.ConstantColumn(30);
                        cd.ConstantColumn(30);
                        cd.ConstantColumn(30);
                        cd.ConstantColumn(30);
                    });

                    t.Header(h =>
                    {
                        RenderMisBanner(h, 7, "II-B. OPERATOR'S CERTIFICATES / PERMITS", MisSectionBannerBg);
                        RenderMisHeaderCell(h, "SERVICES", colSpan: 1, rowSpan: 2, alignLeft: true);
                        RenderMisHeaderCell(h, "RECEIVED", colSpan: 2, rowSpan: 1);
                        RenderMisHeaderCell(h, "ISSUED", colSpan: 2, rowSpan: 1);
                        RenderMisHeaderCell(h, "PENDING", colSpan: 2, rowSpan: 1);
                        RenderMisHeaderCell(h, "NEW");
                        RenderMisHeaderCell(h, "REN");
                        RenderMisHeaderCell(h, "NEW");
                        RenderMisHeaderCell(h, "REN");
                        RenderMisHeaderCell(h, "NEW");
                        RenderMisHeaderCell(h, "REN");
                    });

                    t.Cell().ColumnSpan(7).Background(MisGroupHeaderBg).Border(0.5f).BorderColor(Colors.Black)
                        .PaddingVertical(1.5f).PaddingHorizontal(4).Text("COMMERCIAL OPERATOR").Bold().FontSize(6.3f);
                    var commTot = new MisRowMetrics();
                    foreach (var r in commercialRocRows)
                    {
                        commTot = AddMetrics(commTot, r.M);
                        RenderBodyCell(t, r.Label, alignLeft: true);
                        RenderBodyCell(t, FormatCount(r.M.RecNew));
                        RenderBodyCell(t, FormatCount(r.M.RecRen));
                        RenderBodyCell(t, FormatCount(r.M.ProcNew), bold: r.M.ProcNew > 0);
                        RenderBodyCell(t, FormatCount(r.M.ProcRen), bold: r.M.ProcRen > 0);
                        RenderBodyCell(t, FormatCount(r.M.PendEndNew));
                        RenderBodyCell(t, FormatCount(r.M.PendEndRen));
                    }

                    t.Cell().ColumnSpan(7).Background(MisGroupHeaderBg).Border(0.5f).BorderColor(Colors.Black)
                        .PaddingVertical(1.5f).PaddingHorizontal(4).Text("SPECIAL OPERATORS").Bold().FontSize(6.3f);
                    var specTot = new MisRowMetrics();
                    foreach (var r in specialRocRows)
                    {
                        specTot = AddMetrics(specTot, r.M);
                        RenderBodyCell(t, r.Label, alignLeft: true);
                        RenderBodyCell(t, FormatCount(r.M.RecNew));
                        RenderBodyCell(t, FormatCount(r.M.RecRen));
                        RenderBodyCell(t, FormatCount(r.M.ProcNew), bold: r.M.ProcNew > 0);
                        RenderBodyCell(t, FormatCount(r.M.ProcRen), bold: r.M.ProcRen > 0);
                        RenderBodyCell(t, FormatCount(r.M.PendEndNew));
                        RenderBodyCell(t, FormatCount(r.M.PendEndRen));
                    }

                    var rocGrand = AddMetrics(commTot, specTot);
                    RenderTotalCell(t, "GRAND TOTAL — OPERATOR'S CERTIFICATES", alignLeft: true);
                    RenderTotalCell(t, FormatCount(rocGrand.RecNew));
                    RenderTotalCell(t, FormatCount(rocGrand.RecRen));
                    RenderTotalCell(t, FormatCount(rocGrand.ProcNew));
                    RenderTotalCell(t, FormatCount(rocGrand.ProcRen));
                    RenderTotalCell(t, FormatCount(rocGrand.PendEndNew));
                    RenderTotalCell(t, FormatCount(rocGrand.PendEndRen));
                });

                row.RelativeItem(0.65f).PaddingLeft(5).Table(t =>
                {
                    t.ColumnsDefinition(cd =>
                    {
                        cd.RelativeColumn();
                        cd.ConstantColumn(62);
                    });

                    t.Header(h =>
                    {
                        RenderMisBanner(h, 2, "III. NUMBER OF EXISTING", MisSectionBannerBg);
                        RenderMisHeaderCell(h, "CATEGORY", alignLeft: true);
                        RenderMisHeaderCell(h, "AS OF END\nOF PERIOD");
                    });

                    RenderBodyCell(t, "No. of Radio Dealer", alignLeft: true);
                    RenderBodyCell(t, FormatCount(existingDealers), bold: existingDealers > 0);

                    RenderBodyCell(t, "No. of Radio Manufacturer / Supplier", alignLeft: true);
                    RenderBodyCell(t, FormatCount(existingManufacturers), bold: existingManufacturers > 0);

                    RenderBodyCell(t, "No. of Registered WDN / Short Range Device", alignLeft: true);
                    RenderBodyCell(t, FormatCount(existingWdnSrd), bold: existingWdnSrd > 0);

                    RenderBodyCell(t, "No. of Registered Mobile Phone Equipment / CPE", alignLeft: true);
                    RenderBodyCell(t, FormatCount(existingMobileEquip), bold: existingMobileEquip > 0);

                    RenderTotalCell(t, "TOTAL EXISTING ENTITIES", alignLeft: true);
                    RenderTotalCell(t, FormatCount(totalExisting));
                });
            });

            // =================================================================
            // SECTION VIII (CONTROL & ENFORCEMENT) & SECTION IX (REGIONAL FINANCIAL STATUS)
            // Exact MIS-EDGE-REPORT.pdf Page 8 structure
            // =================================================================
            col.Item().PaddingTop(6).Row(row =>
            {
                row.RelativeItem(0.95f).PaddingRight(5).Table(t =>
                {
                    t.ColumnsDefinition(cd =>
                    {
                        cd.RelativeColumn();
                        cd.ConstantColumn(82);
                    });

                    t.Header(h =>
                    {
                        RenderMisBanner(h, 2, "VIII. CONTROL, ENFORCEMENT & EXAMINATIONS", MisSectionBannerBg);
                        RenderMisHeaderCell(h, "SERVICES / INDICATOR", alignLeft: true);
                        RenderMisHeaderCell(h, "ACTUAL THIS\nPERIOD");
                    });

                    RenderBodyCell(t, "Total Applications Logged (Total Transactions)", alignLeft: true);
                    RenderBodyCell(t, $"{totalApps:N0} ({totalTransactions:N0} tx)", bold: true);

                    RenderBodyCell(t, "Licenses / Permits / Certificates Issued (Encoded)", alignLeft: true);
                    RenderBodyCell(t, issuedCount.ToString("N0"), bold: true);

                    RenderBodyCell(t, "% Licenses / Permits / Certificates Processed On Time", alignLeft: true);
                    RenderBodyCell(t, $"{complianceRate}%", bold: true);

                    RenderBodyCell(t, "Applications Returned / Deficient for Compliance", alignLeft: true);
                    RenderBodyCell(t, returnedCount.ToString("N0"));

                    RenderBodyCell(t, "No. of Examinations Conducted (ROCE / Amateur)", alignLeft: true);
                    RenderBodyCell(t, examApps.ToString("N0"), bold: examApps > 0);

                    RenderBodyCell(t, "No. of Examinees Processed", alignLeft: true);
                    RenderBodyCell(t, examExaminees.ToString("N0"), bold: examExaminees > 0);

                    RenderBodyCell(t, "Official Receipts (AF-51) Issued & Verified", alignLeft: true);
                    RenderBodyCell(t, paidTx.Count.ToString("N0"), bold: true);

                    RenderBodyCell(t, "Validated AGDB / BTr Bank Deposit Batches", alignLeft: true);
                    RenderBodyCell(t, _model.BankDeposits.Count.ToString("N0"));

                    RenderBodyCell(t, "Client Satisfaction Rating (CSAT Survey Average)", alignLeft: true);
                    RenderBodyCell(t, $"{_model.AverageCsat:F2} / 5.00 ({_model.FeedbackCount} resp.)", bold: true);
                });

                row.RelativeItem(1.05f).PaddingLeft(5).Table(t =>
                {
                    t.ColumnsDefinition(cd =>
                    {
                        cd.RelativeColumn();
                        cd.ConstantColumn(92);
                    });

                    t.Header(h =>
                    {
                        RenderMisBanner(h, 2, "IX. REGIONAL FINANCIAL STATUS", MisSectionBannerBg);
                        RenderMisHeaderCell(h, "COLLECTION / REMITTANCE PARTICULAR", alignLeft: true);
                        RenderMisHeaderCell(h, "AMOUNT (PHP)");
                    });

                    RenderBodyCell(t, "A) Permit Fees", alignLeft: true);
                    RenderBodyCell(t, FormatCurrency(uacsTotals.PermitFees), alignRight: true);

                    RenderBodyCell(t, "B) Registration Fees", alignLeft: true);
                    RenderBodyCell(t, FormatCurrency(uacsTotals.RegistrationFees), alignRight: true);

                    RenderBodyCell(t, "C) Clearance and Certification Fees", alignLeft: true);
                    RenderBodyCell(t, FormatCurrency(uacsTotals.ClearanceFees), alignRight: true);

                    RenderBodyCell(t, "D) Licensing Fees (RSL / ROC)", alignLeft: true);
                    RenderBodyCell(t, FormatCurrency(uacsTotals.LicenseFees), alignRight: true);

                    RenderBodyCell(t, "E) Supervision and Regulation Fees (SRF)", alignLeft: true);
                    RenderBodyCell(t, FormatCurrency(uacsTotals.SupervisionFees), alignRight: true);

                    RenderBodyCell(t, "F) Spectrum Usage Fees (SUF)", alignLeft: true);
                    RenderBodyCell(t, FormatCurrency(uacsTotals.SpectrumSuf), alignRight: true);

                    RenderBodyCell(t, "J) Fines and Penalties (Service Income)", alignLeft: true);
                    RenderBodyCell(t, FormatCurrency(uacsTotals.FinesPenalties), alignRight: true);

                    RenderBodyCell(t, "L) Examination Fees", alignLeft: true);
                    RenderBodyCell(t, FormatCurrency(uacsTotals.ExamFees), alignRight: true);

                    RenderBodyCell(t, "K / N) Other Service & Miscellaneous Income", alignLeft: true);
                    RenderBodyCell(t, FormatCurrency(uacsTotals.OtherIncome), alignRight: true);

                    RenderBodyCell(t, "Amount of Regulatory Collection this Period (Net of DST)", alignLeft: true, bold: true);
                    RenderBodyCell(t, FormatCurrency(netNgp), alignRight: true, bold: true);

                    RenderBodyCell(t, "Documentary Stamp Tax (DST) Collected / Deposited", alignLeft: true);
                    RenderBodyCell(t, $"{FormatCurrency(uacsTotals.Dst)} / {FormatCurrency(depositMetrics.DstDeposited)}", alignRight: true);

                    RenderBodyCell(t, "Amount Deposited this Period (Undeposited on Hand)", alignLeft: true, bold: true);
                    RenderBodyCell(t, $"{FormatCurrency(depositMetrics.TotalDeposited)} ({FormatCurrency(depositMetrics.UndepositedBalance)})", alignRight: true, bold: true);

                    RenderTotalCell(t, "GRAND TOTAL AMOUNT COLLECTED", alignLeft: true);
                    RenderTotalCell(t, $"PHP {FormatCurrency(depositMetrics.TotalCollected)}", alignRight: true);
                });
            });

            var misPrepared = ResolveMisOfficer("MIS / Planning Officer");
            var chiefEod = ResolveChiefEod("Chief, EOD / OIC-EOD");
            var director = ResolveRegionalDirector("Regional Director");

            col.Item().PaddingTop(8).Element(c => ComposeSignatories(
                c,
                ("Prepared by:", misPrepared.Name, misPrepared.Role),
                ("Noted by:", chiefEod.Name, chiefEod.Role),
                ("Approved by:", director.Name, director.Role)));
        });
    }
}
