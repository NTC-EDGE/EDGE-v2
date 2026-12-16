using System;
using System.Collections.Generic;
using System.Linq;
using EDGE.Application.Reports.Helpers;
using EDGE.Domain.Enums;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;

namespace EDGE.Infrastructure.Printing.Reports;

public partial class StatutoryReportDocument
{
    // =========================================================================
    // 2. NTC-COA-APP26-M & NTC-COA-APP26-D: COA GAM Appendix 26 (RCD)
    // =========================================================================
    private void ComposeCoaAppendix26Report(IContainer container)
    {
        var paidTx = _model.PaidTransactions;
        var uacsRows = paidTx.Select(tx =>
        {
            var matchedOr = FindMatchingReceipt(tx);
            var breakdown = ClassifyTransactionUacs(tx, matchedOr);
            string depositStatus = matchedOr != null
                ? (matchedOr.Status == ReceiptStatus.Deposited || matchedOr.Deposit != null || matchedOr.DstDeposit != null
                    ? $"DEPOSITED ({matchedOr.Deposit?.DepositSlipNumber ?? matchedOr.DstDeposit?.DepositSlipNumber ?? "AGDB"})"
                    : "UNDEPOSITED")
                : "REMITTED";
            return (
                Date: tx.Date,
                OrNumber: tx.RefNo ?? string.Empty,
                Payor: tx.ApplicantName ?? string.Empty,
                Particulars: tx.ServiceType ?? string.Empty,
                Amount: tx.Amount,
                Breakdown: (UacsBreakdown?)breakdown,
                DepositStatus: depositStatus,
                IsCancelled: false
            );
        }).ToList();

        var existingOrNos = new HashSet<string>(
            uacsRows.Where(r => !string.IsNullOrWhiteSpace(r.OrNumber)).Select(r => r.OrNumber.Trim()),
            StringComparer.OrdinalIgnoreCase);

        foreach (var cancelled in _model.CancelledOfficialReceipts)
        {
            var orNo = (cancelled.OfficialReceiptNumber ?? string.Empty).Trim();
            if (!string.IsNullOrWhiteSpace(orNo) && existingOrNos.Contains(orNo))
            {
                continue;
            }

            var reason = !string.IsNullOrWhiteSpace(cancelled.CancellationReason)
                ? $"CANCELLED — {cancelled.CancellationReason.Trim()}"
                : "CANCELLED OFFICIAL RECEIPT";

            uacsRows.Add((
                Date: cancelled.IssuedAt,
                OrNumber: orNo,
                Payor: "CANCELLED",
                Particulars: reason,
                Amount: 0m,
                Breakdown: null,
                DepositStatus: "CANCELLED",
                IsCancelled: true
            ));
        }

        uacsRows = uacsRows
            .OrderBy(r => r.OrNumber, StringComparer.OrdinalIgnoreCase)
            .ThenBy(r => r.Date)
            .ToList();

        var totals = ComputeUacsTotals(paidTx);
        var depositMetrics = ComputeDepositMetrics(paidTx, totals.Dst);

        container.Column(col =>
        {
            // COA Appendix 26 Metadata Banner (Official GAM Vol. II Header Fields)
            var effectiveFundCluster = !string.IsNullOrWhiteSpace(_model.FundCluster) ? _model.FundCluster.Trim() : "—";
            var rcCode = !string.IsNullOrWhiteSpace(_model.ResponsibilityCenterCode) ? _model.ResponsibilityCenterCode.Trim() : "—";
            var mfoPap = !string.IsNullOrWhiteSpace(_model.MfoPapCode) ? _model.MfoPapCode.Trim() : "—";
            var entityDisplay = !string.IsNullOrWhiteSpace(_model.TenantName)
                ? $"NATIONAL TELECOMMUNICATIONS COMMISSION — {_model.TenantName.ToUpperInvariant()}"
                : "NATIONAL TELECOMMUNICATIONS COMMISSION";
            var orderedOrs = uacsRows
                .Where(row => !string.IsNullOrWhiteSpace(row.OrNumber))
                .OrderBy(row => row.OrNumber, StringComparer.OrdinalIgnoreCase)
                .Select(row => row.OrNumber.Trim())
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();
            var orRangeLabel = orderedOrs.Count > 0
                ? (orderedOrs.Count == 1 ? orderedOrs[0] : $"{orderedOrs.First()} to {orderedOrs.Last()}")
                : "N/A";
            int cancelledOrCount = uacsRows.Count(r => r.IsCancelled);

            col.Item().Border(0.8f).BorderColor(Colors.Black).Padding(4).Row(r =>
            {
                r.RelativeItem().Column(c =>
                {
                    c.Item().Text($"Entity Name: {entityDisplay}").Bold().FontSize(7.5f);
                    c.Item().Text($"Fund Cluster: {effectiveFundCluster}   |   Responsibility Center Code: {rcCode}   |   MFO/PAP: {mfoPap}").FontSize(6.8f);
                });
                r.ConstantItem(235).Column(c =>
                {
                    c.Item().AlignRight().Text("COA GAM Volume II — Appendix 26 (RCD)").Bold().FontSize(7.5f);
                    c.Item().AlignRight().Text($"Report No.: RCD-{_model.GeneratedAt:yyyyMMdd}   •   Period: {_model.Period}").FontSize(6.8f);
                });
            });

            // A. COLLECTIONS TABLE (Official GAM Vol. II Appendix 26 Columns)
            col.Item().PaddingTop(4).Table(t =>
            {
                t.ColumnsDefinition(cd =>
                {
                    cd.ConstantColumn(42); // OR Date
                    cd.ConstantColumn(52); // OR No.
                    cd.ConstantColumn(28); // RC Code
                    cd.RelativeColumn(1.15f); // Payor
                    cd.RelativeColumn(1.05f); // Particulars
                    cd.ConstantColumn(44); // MFO/PAP
                    cd.ConstantColumn(46); // Total per OR
                    cd.ConstantColumn(38); // Permit (40201010)
                    cd.ConstantColumn(38); // License (40201060)
                    cd.ConstantColumn(36); // Reg (40201020)
                    cd.ConstantColumn(36); // Clr/Exm (40201030/40)
                    cd.ConstantColumn(35); // SRF (40201070)
                    cd.ConstantColumn(36); // SUF (40201080)
                    cd.ConstantColumn(36); // Insp/Fil (40201100/130)
                    cd.ConstantColumn(34); // Fines (40201140)
                    cd.ConstantColumn(32); // DST (20201050)
                    cd.ConstantColumn(35); // Other (40201990)
                    cd.ConstantColumn(50); // Deposit Status
                });

                t.Header(h =>
                {
                    RenderSectionTitleRow(h, 18, "I. REPORT OF COLLECTIONS AND DEPOSITS — SCHEDULE OF OFFICIAL RECEIPTS BY UACS OBJECT CODE");
                    RenderTableHeaderCell(h, "OR DATE");
                    RenderTableHeaderCell(h, "OR NO.");
                    RenderTableHeaderCell(h, "RC\nCODE");
                    RenderTableHeaderCell(h, "PAYOR / ENTITY", alignLeft: true);
                    RenderTableHeaderCell(h, "PARTICULARS", alignLeft: true);
                    RenderTableHeaderCell(h, "MFO /\nPAP");
                    RenderTableHeaderCell(h, "TOTAL\nPER OR");
                    RenderTableHeaderCell(h, "PERMIT\n40201010");
                    RenderTableHeaderCell(h, "LICENSE\n40201060");
                    RenderTableHeaderCell(h, "REGIST.\n40201020");
                    RenderTableHeaderCell(h, "CLR/EXM\n40201030/40");
                    RenderTableHeaderCell(h, "SUPERV.\n40201070");
                    RenderTableHeaderCell(h, "SPECTRUM\n40201080");
                    RenderTableHeaderCell(h, "INSP/FIL\n40201100/130");
                    RenderTableHeaderCell(h, "FINES\n40201140");
                    RenderTableHeaderCell(h, "DST\n20201050");
                    RenderTableHeaderCell(h, "OTHER\n40201990");
                    RenderTableHeaderCell(h, "DEPOSIT\nSTATUS");
                });

                if (uacsRows.Count == 0)
                {
                    t.Cell().ColumnSpan(18).Border(0.5f).BorderColor("#CBD5E1").Padding(8).AlignCenter()
                        .Text("No Official Receipt collections recorded for the selected date range.").Italic().FontColor(Colors.Grey.Darken1);
                }
                else
                {
                    foreach (var item in uacsRows)
                    {
                        if (item.IsCancelled || item.Breakdown == null)
                        {
                            RenderBodyCell(t, item.Date.ToString("yyyy-MM-dd"));
                            RenderBodyCell(t, item.OrNumber, bold: true);
                            RenderBodyCell(t, rcCode);
                            RenderBodyCell(t, "CANCELLED", alignLeft: true, bold: true);
                            RenderBodyCell(t, Truncate(item.Particulars, 22), alignLeft: true);
                            RenderBodyCell(t, Truncate(mfoPap, 10));
                            RenderBodyCell(t, "0.00", alignRight: true);
                            for (int colIdx = 0; colIdx < 10; colIdx++)
                            {
                                RenderBodyCell(t, "-", alignRight: true);
                            }
                            RenderBodyCell(t, "CANCELLED", bold: true);
                            continue;
                        }

                        var b = item.Breakdown;
                        decimal otherGroup = b.OtherIncome + b.SeminarFees + b.NonOperatingIncome + b.MiscellaneousIncome;
                        RenderBodyCell(t, item.Date.ToString("yyyy-MM-dd"));
                        RenderBodyCell(t, item.OrNumber, bold: true);
                        RenderBodyCell(t, rcCode);
                        RenderBodyCell(t, Truncate(item.Payor, 22), alignLeft: true);
                        RenderBodyCell(t, Truncate(item.Particulars, 20), alignLeft: true);
                        RenderBodyCell(t, Truncate(mfoPap, 10));
                        RenderBodyCell(t, FormatCurrency(item.Amount), alignRight: true, bold: true);
                        RenderBodyCell(t, FormatZeroDash(b.PermitFees), alignRight: true);
                        RenderBodyCell(t, FormatZeroDash(b.LicenseFees), alignRight: true);
                        RenderBodyCell(t, FormatZeroDash(b.RegistrationFees), alignRight: true);
                        RenderBodyCell(t, FormatZeroDash(b.ClearanceFees + b.ExamFees), alignRight: true);
                        RenderBodyCell(t, FormatZeroDash(b.SupervisionFees), alignRight: true);
                        RenderBodyCell(t, FormatZeroDash(b.SpectrumSuf), alignRight: true);
                        RenderBodyCell(t, FormatZeroDash(b.InspectionFees + b.ProcessingFilingFees), alignRight: true);
                        RenderBodyCell(t, FormatZeroDash(b.FinesPenalties), alignRight: true);
                        RenderBodyCell(t, FormatZeroDash(b.Dst), alignRight: true);
                        RenderBodyCell(t, FormatZeroDash(otherGroup), alignRight: true);
                        RenderBodyCell(t, Truncate(item.DepositStatus, 13), bold: item.DepositStatus.StartsWith("DEPOSITED"));
                    }
                }

                decimal totOtherGroup = totals.OtherIncome + totals.SeminarFees + totals.NonOperatingIncome + totals.MiscellaneousIncome;
                RenderTotalCell(t, "TOTAL", colspan: 6, alignLeft: true);
                RenderTotalCell(t, FormatCurrency(depositMetrics.TotalCollected), alignRight: true);
                RenderTotalCell(t, FormatCurrency(totals.PermitFees), alignRight: true);
                RenderTotalCell(t, FormatCurrency(totals.LicenseFees), alignRight: true);
                RenderTotalCell(t, FormatCurrency(totals.RegistrationFees), alignRight: true);
                RenderTotalCell(t, FormatCurrency(totals.ClearanceFees + totals.ExamFees), alignRight: true);
                RenderTotalCell(t, FormatCurrency(totals.SupervisionFees), alignRight: true);
                RenderTotalCell(t, FormatCurrency(totals.SpectrumSuf), alignRight: true);
                RenderTotalCell(t, FormatCurrency(totals.InspectionFees + totals.ProcessingFilingFees), alignRight: true);
                RenderTotalCell(t, FormatCurrency(totals.FinesPenalties), alignRight: true);
                RenderTotalCell(t, FormatCurrency(totals.Dst), alignRight: true);
                RenderTotalCell(t, FormatCurrency(totOtherGroup), alignRight: true);
                RenderTotalCell(t, cancelledOrCount > 0 ? $"{paidTx.Count} ORs (+{cancelledOrCount} Canc.)" : $"{paidTx.Count} ORs");
            });

            // B. SCHEDULE OF BANK DEPOSITS / REMITTANCES & RECONCILIATION
            if (_model.BankDeposits.Count > 0)
            {
                col.Item().PaddingTop(4).Table(t =>
                {
                    t.ColumnsDefinition(cd =>
                    {
                        cd.ConstantColumn(60); // Deposit Date
                        cd.ConstantColumn(90); // Deposit Slip No.
                        cd.RelativeColumn(1.4f); // Depository Bank & Account
                        cd.ConstantColumn(95); // Fund Cluster
                        cd.ConstantColumn(65); // Cash
                        cd.ConstantColumn(65); // Check
                        cd.ConstantColumn(70); // Total Deposited
                        cd.ConstantColumn(45); // ORs
                        cd.ConstantColumn(65); // Status
                    });

                    t.Header(h =>
                    {
                        RenderSectionTitleRow(h, 9, "II. SCHEDULE OF VALIDATED BANK DEPOSITS / AGDB REMITTANCE BATCHES");
                        RenderTableHeaderCell(h, "DEPOSIT DATE");
                        RenderTableHeaderCell(h, "DEPOSIT SLIP NO.");
                        RenderTableHeaderCell(h, "AUTHORIZED GOVT DEPOSITORY BANK (AGDB)", alignLeft: true);
                        RenderTableHeaderCell(h, "FUND CLUSTER");
                        RenderTableHeaderCell(h, "CASH AMOUNT");
                        RenderTableHeaderCell(h, "CHECK AMOUNT");
                        RenderTableHeaderCell(h, "TOTAL DEPOSITED");
                        RenderTableHeaderCell(h, "OR COUNT");
                        RenderTableHeaderCell(h, "STATUS");
                    });

                    foreach (var d in _model.BankDeposits)
                    {
                        string bankInfo = d.BankAccount != null
                            ? $"{d.BankAccount.BankName} — Acct #{d.BankAccount.AccountNumber}"
                            : "LandBank / DBP — BTr Treasury Account";
                        string fundCluster = d.BankAccount != null && !string.IsNullOrWhiteSpace(d.BankAccount.FundCluster)
                            ? d.BankAccount.FundCluster
                            : $"{effectiveFundCluster} (NGP)";
                        string categorySuffix = string.Equals(d.DepositCategory, "Dst", StringComparison.OrdinalIgnoreCase)
                            ? " [DST]"
                            : string.Equals(d.DepositCategory, "OtherCollections", StringComparison.OrdinalIgnoreCase)
                                ? " [Other]"
                                : string.Empty;
                        int linkedOrCount = d.Receipts.Select(r => r.Id).Concat(d.DstReceipts.Select(r => r.Id)).Distinct().Count();

                        RenderBodyCell(t, d.DepositDate.ToString("yyyy-MM-dd"));
                        RenderBodyCell(t, d.DepositSlipNumber, bold: true);
                        RenderBodyCell(t, Truncate(bankInfo, 42), alignLeft: true);
                        RenderBodyCell(t, Truncate($"{fundCluster}{categorySuffix}", 24));
                        RenderBodyCell(t, FormatCurrency(d.CashAmount), alignRight: true);
                        RenderBodyCell(t, FormatCurrency(d.CheckAmount), alignRight: true);
                        RenderBodyCell(t, FormatCurrency(d.TotalAmount), alignRight: true, bold: true);
                        RenderBodyCell(t, linkedOrCount.ToString("N0"));
                        RenderBodyCell(t, d.Status.ToString().ToUpperInvariant(), bold: true);
                    }
                });
            }

            // C. ACCOUNTABILITY FOR ACCOUNTABLE FORMS (COA GAM VOL. II APPENDIX 26 — AF-51 BOOKLETS)
            var periodAllReceipts = _model.OfficialReceipts
                .Concat(_model.CancelledOfficialReceipts)
                .ToList();

            col.Item().PaddingTop(4).Table(t =>
            {
                t.ColumnsDefinition(cd =>
                {
                    cd.RelativeColumn(1.6f); // Form Name & Booklet No.
                    cd.ConstantColumn(36);   // Beg Qty
                    cd.ConstantColumn(68);   // Beg From
                    cd.ConstantColumn(68);   // Beg To
                    cd.ConstantColumn(36);   // Issued Qty
                    cd.ConstantColumn(68);   // Issued From
                    cd.ConstantColumn(68);   // Issued To
                    cd.ConstantColumn(36);   // End Qty
                    cd.ConstantColumn(68);   // End From
                    cd.ConstantColumn(68);   // End To
                });

                t.Header(h =>
                {
                    RenderSectionTitleRow(h, 10, "III. ACCOUNTABILITY FOR ACCOUNTABLE FORMS (OFFICIAL RECEIPT — ACCOUNTABLE FORM NO. 51)");
                    RenderTableHeaderCell(h, "NAME OF FORM & BOOKLET NO.", alignLeft: true);
                    RenderTableHeaderCell(h, "BEG.\nQTY");
                    RenderTableHeaderCell(h, "BEG. SERIAL\nFROM");
                    RenderTableHeaderCell(h, "BEG. SERIAL\nTO");
                    RenderTableHeaderCell(h, "ISSUED\nQTY");
                    RenderTableHeaderCell(h, "ISSUED\nFROM");
                    RenderTableHeaderCell(h, "ISSUED\nTO");
                    RenderTableHeaderCell(h, "END.\nQTY");
                    RenderTableHeaderCell(h, "END. SERIAL\nFROM");
                    RenderTableHeaderCell(h, "END. SERIAL\nTO");
                });

                if (_model.OrBooklets.Count == 0)
                {
                    t.Cell().ColumnSpan(10).Border(0.5f).BorderColor("#CBD5E1").Padding(6).AlignCenter()
                        .Text("No Accountable Form 51 (AF-51) booklets registered for this reporting unit.").Italic().FontColor(Colors.Grey.Darken1);
                }
                else
                {
                    foreach (var booklet in _model.OrBooklets.OrderBy(b => b.StartNumber))
                    {
                        var bookletReceipts = periodAllReceipts
                            .Where(r => r.BookletId == booklet.Id)
                            .OrderBy(r => r.OfficialReceiptNumber, StringComparer.OrdinalIgnoreCase)
                            .ToList();

                        int periodIssuedQty = bookletReceipts.Count;
                        string issuedFrom = periodIssuedQty > 0 ? bookletReceipts.First().OfficialReceiptNumber : "-";
                        string issuedTo = periodIssuedQty > 0 ? bookletReceipts.Last().OfficialReceiptNumber : "-";

                        int endingQty = booklet.RemainingCount;
                        string endingFrom = endingQty > 0 ? booklet.FormatOrNumber(booklet.CurrentNumber) : "-";
                        string endingTo = endingQty > 0 ? booklet.FormatOrNumber(booklet.EndNumber) : "-";

                        int begQty = Math.Min(booklet.TotalCount, endingQty + periodIssuedQty);
                        long begStartNum = Math.Max(booklet.StartNumber, booklet.CurrentNumber - periodIssuedQty);
                        string begFrom = begQty > 0 ? booklet.FormatOrNumber(begStartNum) : "-";
                        string begTo = begQty > 0 ? booklet.FormatOrNumber(booklet.EndNumber) : "-";

                        RenderBodyCell(t, $"AF-51 ({booklet.BookletNumber})", alignLeft: true, bold: true);
                        RenderBodyCell(t, begQty.ToString("N0"));
                        RenderBodyCell(t, begFrom);
                        RenderBodyCell(t, begTo);
                        RenderBodyCell(t, periodIssuedQty.ToString("N0"), bold: periodIssuedQty > 0);
                        RenderBodyCell(t, issuedFrom);
                        RenderBodyCell(t, issuedTo);
                        RenderBodyCell(t, endingQty.ToString("N0"), bold: true);
                        RenderBodyCell(t, endingFrom);
                        RenderBodyCell(t, endingTo);
                    }
                }
            });

            // D. SUMMARY, CERTIFICATION & ACCOUNTING UNIT VERIFICATION (COA GAM VOL. II APPENDIX 26)
            col.Item().PaddingTop(4).Border(0.8f).BorderColor(Colors.Black).Padding(5).Row(r =>
            {
                r.RelativeItem(0.46f).Column(c =>
                {
                    c.Item().Text("IV. SUMMARY (RECONCILIATION OF COLLECTIONS & DEPOSITS)").Bold().FontSize(7.1f);
                    c.Item().PaddingTop(2).Text("• Undeposited Collections per last Report: PHP 0.00").FontSize(6.4f);
                    c.Item().Text($"• Add: Collections per OR Nos. {orRangeLabel} ({paidTx.Count} Valid / {cancelledOrCount} Cancelled): PHP {FormatCurrency(depositMetrics.TotalCollected)}").FontSize(6.4f);
                    c.Item().Text($"  (Cash: {FormatCurrency(depositMetrics.CashCollected)} | Check: {FormatCurrency(depositMetrics.CheckCollected)} | Online: {FormatCurrency(depositMetrics.OnlineCollected)})").FontSize(6.2f).FontColor(Colors.Grey.Darken2);
                    c.Item().Text($"• Less: Deposits with AGDB / BTr ({_model.BankDeposits.Count} Batches): PHP {FormatCurrency(depositMetrics.TotalDeposited)}").Bold().FontSize(6.4f);
                    c.Item().Text($"• Undeposited Collections, this Report ({depositMetrics.UndepositedOrCount} ORs Awaiting Deposit): PHP {FormatCurrency(depositMetrics.UndepositedBalance)}").Bold().FontSize(6.4f);
                });

                r.RelativeItem(0.54f).PaddingLeft(8).Column(c =>
                {
                    c.Item().Text("CERTIFICATION (COA GAM VOL. II — APPENDIX 26):").Bold().FontSize(7.1f);
                    c.Item().PaddingTop(2).Text(
                        $"I hereby certify on my official oath that the above is a true statement of all collections and deposits had by me during the period stated above for which Official Receipt Nos. {orRangeLabel} inclusive, were actually issued by me in the amounts shown thereon, and that I have not received money from whatever source without having issued the necessary Official Receipt in acknowledgement thereof.")
                        .FontSize(6.2f).Italic();
                    c.Item().PaddingTop(3).Text("VERIFICATION AND ACKNOWLEDGEMENT (ACCOUNTING UNIT):").Bold().FontSize(6.8f);
                    c.Item().Text(
                        "I hereby certify that the foregoing report of collections and deposits and accountability for accountable forms have been verified and acknowledged receipt of validated deposit slips and duplicate Official Receipts.")
                        .FontSize(6.1f).Italic().FontColor(Colors.Grey.Darken2);
                });
            });

            var cashierSig = ResolveCollectingOfficer("Collecting Officer / Regional Cashier III");
            var accountantSig = ResolveRegionalAccountant("Head, Accounting Unit (FAD)");
            var directorSig = ResolveRegionalDirector("Regional Director");

            col.Item().PaddingTop(5).Element(c => ComposeSignatories(
                c,
                ("PREPARED & CERTIFIED CORRECT BY:", cashierSig.Name, cashierSig.Role),
                ("VERIFIED & ACKNOWLEDGED BY:", accountantSig.Name, accountantSig.Role),
                ("APPROVED BY:", directorSig.Name, directorSig.Role)));
        });
    }

    // =========================================================================
    // 3. NTC-BIR-DST-01: BIR Form 2000-OT Monthly DST Collection & Remittance
    // =========================================================================
    private void ComposeBirDstReport(IContainer container)
    {
        var paidTx = _model.PaidTransactions;
        var rows = paidTx.Select(tx =>
        {
            var matchedOr = FindMatchingReceipt(tx);
            var b = ClassifyTransactionUacs(tx, matchedOr);
            decimal dst = b.HasExplicitLineItems ? b.Dst : (b.Dst > 0m ? b.Dst : (tx.Amount >= 30m ? 30m : 0m));
            decimal net = Math.Max(0m, tx.Amount - dst);
            bool isDeposited = matchedOr == null || matchedOr.Status == ReceiptStatus.Deposited || matchedOr.Deposit != null;
            string remittanceStatus = isDeposited
                ? (matchedOr?.Deposit != null ? $"REMITTED ({matchedOr.Deposit.DepositSlipNumber})" : "REMITTED TO BTr")
                : "FOR REMITTANCE";
            return (Tx: tx, Dst: dst, NetReg: net, IsDeposited: isDeposited, RemittanceStatus: remittanceStatus);
        }).ToList();

        decimal totalGross = rows.Sum(r => r.Tx.Amount);
        decimal totalDst = rows.Sum(r => r.Dst);
        decimal totalDstDeposited = rows.Where(r => r.IsDeposited).Sum(r => r.Dst);
        decimal totalDstUndeposited = Math.Max(0m, totalDst - totalDstDeposited);
        decimal totalNet = rows.Sum(r => r.NetReg);

        container.Column(col =>
        {
            col.Item().Border(0.8f).BorderColor(Colors.Black).Padding(5).Row(r =>
            {
                r.RelativeItem().Column(c =>
                {
                    c.Item().Text("STATUTORY TAX RETURN REFERENCE: BIR Form No. 2000 (Monthly DST Declaration/Return) — NIRC Sec. 173 & 188 (TRAIN Law)").Bold().FontSize(7.3f);
                    c.Item().Text("Tax Type: Documentary Stamp Tax (Constructive Affixture)   |   ATC: DS125 (Certificates / Licenses / Permits)   |   Filing Deadline: Within 5 days after close of month").FontSize(6.6f);
                });
                r.ConstantItem(225).Column(c =>
                {
                    c.Item().AlignRight().Text($"DST Collected: PHP {FormatCurrency(totalDst)}   |   Remitted: PHP {FormatCurrency(totalDstDeposited)}").Bold().FontSize(7.1f);
                    c.Item().AlignRight().Text($"UACS Code: 2-02-01-050 (Due to BIR)   |   Undeposited: PHP {FormatCurrency(totalDstUndeposited)}").FontSize(6.6f);
                });
            });

            col.Item().PaddingTop(5).Table(t =>
            {
                t.ColumnsDefinition(cd =>
                {
                    cd.ConstantColumn(50); // Date
                    cd.ConstantColumn(60); // OR No.
                    cd.RelativeColumn(1.3f); // Payor
                    cd.RelativeColumn(1.3f); // Document / Certificate
                    cd.ConstantColumn(58); // Gross OR
                    cd.ConstantColumn(58); // Net Regulatory
                    cd.ConstantColumn(52); // DST (20201050)
                    cd.ConstantColumn(75); // Remittance Status
                });

                t.Header(h =>
                {
                    RenderSectionTitleRow(h, 8, "SCHEDULE OF CONSTRUCTIVE DOCUMENTARY STAMP TAX (DST) COLLECTIONS & REMITTANCE STATUS");
                    RenderTableHeaderCell(h, "OR DATE");
                    RenderTableHeaderCell(h, "OR NUMBER");
                    RenderTableHeaderCell(h, "TAXPAYER / PAYOR NAME", alignLeft: true);
                    RenderTableHeaderCell(h, "TAXABLE CERTIFICATE / LICENSE / PERMIT", alignLeft: true);
                    RenderTableHeaderCell(h, "GROSS OR");
                    RenderTableHeaderCell(h, "NET REG. FEE");
                    RenderTableHeaderCell(h, "DST (SEC. 188)");
                    RenderTableHeaderCell(h, "REMITTANCE");
                });

                if (rows.Count == 0)
                {
                    t.Cell().ColumnSpan(8).Border(0.5f).BorderColor("#CBD5E1").Padding(8).AlignCenter()
                        .Text("No Documentary Stamp Tax collections recorded for the selected period.").Italic().FontColor(Colors.Grey.Darken1);
                }
                else
                {
                    foreach (var r in rows)
                    {
                        RenderBodyCell(t, r.Tx.Date.ToString("yyyy-MM-dd"));
                        RenderBodyCell(t, r.Tx.RefNo, bold: true);
                        RenderBodyCell(t, Truncate(r.Tx.ApplicantName, 30), alignLeft: true);
                        RenderBodyCell(t, Truncate(r.Tx.ServiceType, 30), alignLeft: true);
                        RenderBodyCell(t, FormatCurrency(r.Tx.Amount), alignRight: true);
                        RenderBodyCell(t, FormatCurrency(r.NetReg), alignRight: true);
                        RenderBodyCell(t, FormatCurrency(r.Dst), alignRight: true, bold: true);
                        RenderBodyCell(t, Truncate(r.RemittanceStatus, 18), bold: r.IsDeposited);
                    }
                }

                RenderTotalCell(t, $"TOTAL ({rows.Count} OFFICIAL RECEIPTS)", colspan: 4, alignLeft: true);
                RenderTotalCell(t, FormatCurrency(totalGross), alignRight: true);
                RenderTotalCell(t, FormatCurrency(totalNet), alignRight: true);
                RenderTotalCell(t, $"PHP {FormatCurrency(totalDst)}", alignRight: true);
                RenderTotalCell(t, $"Remitted: {FormatCurrency(totalDstDeposited)}");
            });

            var dstCashier = ResolveCollectingOfficer("Collecting Officer / Cashier III");
            var dstAccountant = ResolveRegionalAccountant("Head, Accounting Unit");
            var dstDirector = ResolveRegionalDirector("Regional Director");

            col.Item().PaddingTop(8).Element(c => ComposeSignatories(
                c,
                ("PREPARED BY:", dstCashier.Name, dstCashier.Role),
                ("CERTIFIED CORRECT BY:", dstAccountant.Name, dstAccountant.Role),
                ("APPROVED FOR REMITTANCE BY:", dstDirector.Name, dstDirector.Role)));
        });
    }

    // =========================================================================
    // 4. NTC-BTR-INC-01: BTr Monthly Report of Income Collected & Deposited
    // =========================================================================
    private void ComposeBtrIncomeReport(IContainer container)
    {
        var paidTx = _model.PaidTransactions;
        var totals = ComputeUacsTotals(paidTx);
        var depositedTotals = ComputeDepositedUacsTotals(paidTx);
        var depositMetrics = ComputeDepositMetrics(paidTx, totals.Dst);

        var effectiveFundCluster = !string.IsNullOrWhiteSpace(_model.FundCluster) ? _model.FundCluster.Trim() : "—";
        var effectiveRcCode = !string.IsNullOrWhiteSpace(_model.ResponsibilityCenterCode) ? _model.ResponsibilityCenterCode.Trim() : "—";
        var ngpFundLabel = effectiveFundCluster != "—"
            ? $"{effectiveFundCluster} — BTr-NGAs Fees & Charges"
            : "BTr-NGAs Fees & Charges";

        var byCode = ComputeCollectedAndDepositedByUacsCode(paidTx);

        var activeNgAccounts = _model.UacsCatalog?.ActiveNgAccounts ?? SoaUacsAccountMapper.OfficialNgAccounts;
        var activeTaxAccounts = _model.UacsCatalog?.ActiveTaxAccounts is { Count: > 0 } taxList
            ? taxList
            : new[]
            {
                new NgAccountDefinition(
                    SoaUacsAccountMapper.CodeDstDueToBir,
                    "Due to BIR — Documentary Stamp Tax (SOA 4-01-04-010 Constructive Affixture)",
                    "NIRC Sec. 188 / RA 10963",
                    "BTr-BIR-Doc Stamp (IATF)")
            };

        var schedule = new List<(string Code, string Title, string LegalBasis, decimal Collected, decimal Deposited, string Fund)>();
        var coveredCodes = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var acc in activeNgAccounts)
        {
            coveredCodes.Add(acc.Code);
            byCode.TryGetValue(acc.Code, out var amt);
            string fund = string.Equals(acc.DefaultFundLabel, "BTr-NGAs Fees & Charges", StringComparison.OrdinalIgnoreCase)
                ? ngpFundLabel
                : acc.DefaultFundLabel;
            schedule.Add((acc.Code, acc.Title, acc.LegalBasis, amt.Collected, amt.Deposited, fund));
        }

        // Preserve any non-tax balance whose code was deactivated or not listed in activeNgAccounts
        foreach (var kvp in byCode)
        {
            if (coveredCodes.Contains(kvp.Key)) continue;
            if (activeTaxAccounts.Any(t => string.Equals(t.Code, kvp.Key, StringComparison.OrdinalIgnoreCase))) continue;
            if (kvp.Value.Collected <= 0m && kvp.Value.Deposited <= 0m) continue;

            coveredCodes.Add(kvp.Key);
            schedule.Add((kvp.Key, $"UACS Account ({kvp.Key})", "NTC / GAM Vol. I", kvp.Value.Collected, kvp.Value.Deposited, ngpFundLabel));
        }

        foreach (var tax in activeTaxAccounts)
        {
            coveredCodes.Add(tax.Code);
            byCode.TryGetValue(tax.Code, out var amt);
            schedule.Add((tax.Code, tax.Title, tax.LegalBasis, amt.Collected, amt.Deposited, tax.DefaultFundLabel));
        }

        container.Column(col =>
        {
            col.Item().Border(0.8f).BorderColor(Colors.Black).Padding(4).Row(r =>
            {
                r.RelativeItem().Column(c =>
                {
                    var btrEntity = !string.IsNullOrWhiteSpace(_model.TenantName) ? $"NTC {_model.TenantName}" : "NTC";
                    c.Item().Text("BTr Treasury Circular Nos. 02-2022 / 03-2024 / 03-2025 — List of Deposited Collections (NGCDS / UACS)").Bold().FontSize(7.3f);
                    c.Item().Text($"Entity: {btrEntity}   |   Fund Cluster: {effectiveFundCluster}   |   RC Code: {effectiveRcCode}").FontSize(6.6f);
                });
                r.ConstantItem(215).Column(c =>
                {
                    c.Item().AlignRight().Text($"Total Collected: PHP {FormatCurrency(depositMetrics.TotalCollected)}").Bold().FontSize(7.1f);
                    c.Item().AlignRight().Text($"Deposited to AGDB/BTr: PHP {FormatCurrency(depositMetrics.TotalDeposited)}").FontSize(6.6f);
                });
            });

            col.Item().PaddingTop(4).Table(t =>
            {
                t.ColumnsDefinition(cd =>
                {
                    cd.ConstantColumn(72);
                    cd.RelativeColumn(1.8f);
                    cd.RelativeColumn(0.95f);
                    cd.RelativeColumn(1.05f);
                    cd.ConstantColumn(78);
                    cd.ConstantColumn(78);
                    cd.ConstantColumn(72);
                });

                t.Header(h =>
                {
                    RenderSectionTitleRow(h, 7, "I. STATEMENT OF INCOME COLLECTED AND DEPOSITED WITH THE BUREAU OF THE TREASURY (BTr)");
                    RenderTableHeaderCell(h, "UACS CODE");
                    RenderTableHeaderCell(h, "REVENUE ACCOUNT TITLE / DESCRIPTION", alignLeft: true);
                    RenderTableHeaderCell(h, "STATUTORY BASIS", alignLeft: true);
                    RenderTableHeaderCell(h, "FUND CLUSTER", alignLeft: true);
                    RenderTableHeaderCell(h, "COLLECTED (PHP)");
                    RenderTableHeaderCell(h, "DEPOSITED (BTr)");
                    RenderTableHeaderCell(h, "UNDEPOSITED");
                });

                foreach (var row in schedule)
                {
                    decimal undep = Math.Max(0m, row.Collected - row.Deposited);
                    RenderBodyCell(t, row.Code, bold: true);
                    RenderBodyCell(t, row.Title, alignLeft: true);
                    RenderBodyCell(t, row.LegalBasis, alignLeft: true);
                    RenderBodyCell(t, row.Fund, alignLeft: true);
                    RenderBodyCell(t, FormatCurrency(row.Collected), alignRight: true, bold: row.Collected > 0);
                    RenderBodyCell(t, FormatCurrency(row.Deposited), alignRight: true, bold: row.Deposited > 0);
                    RenderBodyCell(t, FormatCurrency(undep), alignRight: true, bold: undep > 0);
                }

                RenderTotalCell(t, "GRAND TOTAL NATIONAL TREASURY COLLECTIONS & DEPOSITS", colspan: 4, alignLeft: true);
                RenderTotalCell(t, $"PHP {FormatCurrency(depositMetrics.TotalCollected)}", alignRight: true);
                RenderTotalCell(t, $"PHP {FormatCurrency(depositMetrics.TotalDeposited)}", alignRight: true);
                RenderTotalCell(t, $"PHP {FormatCurrency(depositMetrics.UndepositedBalance)}", alignRight: true);
            });

            if (_model.BankDeposits.Count > 0)
            {
                col.Item().PaddingTop(5).Table(t =>
                {
                    t.ColumnsDefinition(cd =>
                    {
                        cd.ConstantColumn(65);
                        cd.ConstantColumn(95);
                        cd.RelativeColumn(1.5f);
                        cd.ConstantColumn(95);
                        cd.ConstantColumn(75);
                        cd.ConstantColumn(75);
                        cd.ConstantColumn(80);
                    });

                    t.Header(h =>
                    {
                        RenderSectionTitleRow(h, 7, "II. VALIDATED BANK DEPOSIT SLIPS / AGDB TREASURY REMITTANCES");
                        RenderTableHeaderCell(h, "DEPOSIT DATE");
                        RenderTableHeaderCell(h, "DEPOSIT SLIP NO.");
                        RenderTableHeaderCell(h, "DEPOSITORY BANK & ACCOUNT", alignLeft: true);
                        RenderTableHeaderCell(h, "FUND CLUSTER");
                        RenderTableHeaderCell(h, "CASH REMITTED");
                        RenderTableHeaderCell(h, "CHECK REMITTED");
                        RenderTableHeaderCell(h, "TOTAL DEPOSITED");
                    });

                    foreach (var d in _model.BankDeposits)
                    {
                        string bankInfo = d.BankAccount != null
                            ? $"{d.BankAccount.BankName} ({d.BankAccount.AccountNumber})"
                            : "Authorized Govt Depository Bank (BTr)";
                        RenderBodyCell(t, d.DepositDate.ToString("yyyy-MM-dd"));
                        RenderBodyCell(t, d.DepositSlipNumber, bold: true);
                        RenderBodyCell(t, bankInfo, alignLeft: true);
                        RenderBodyCell(t, d.BankAccount?.FundCluster ?? effectiveFundCluster);
                        RenderBodyCell(t, FormatCurrency(d.CashAmount), alignRight: true);
                        RenderBodyCell(t, FormatCurrency(d.CheckAmount), alignRight: true);
                        RenderBodyCell(t, FormatCurrency(d.TotalAmount), alignRight: true, bold: true);
                    }
                });
            }

            var btrCashier = ResolveCollectingOfficer("Regional Cashier III");
            var btrAccountant = ResolveRegionalAccountant("Chief Accountant / FAD");
            var btrDirector = ResolveRegionalDirector("Regional Director");

            col.Item().PaddingTop(8).Element(c => ComposeSignatories(
                c,
                ("PREPARED BY:", btrCashier.Name, btrCashier.Role),
                ("CERTIFIED CORRECT BY:", btrAccountant.Name, btrAccountant.Role),
                ("APPROVED BY:", btrDirector.Name, btrDirector.Role)));
        });
    }
}
