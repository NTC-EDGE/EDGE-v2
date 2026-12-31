using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Reports.Helpers;
using EDGE.Application.Tenants.DTOs;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;

namespace EDGE.Infrastructure.Printing.Reports;

public partial class StatutoryReportDocument
{
    // =========================================================================
    // Helper Methods, Real Line-Item UACS Classification & Deposit Metrics
    // =========================================================================
    private List<DateTime> BuildVolumeMonthBuckets()
    {
        bool hasStart = DateTime.TryParse(_model.StartDate, out var sDate);
        bool hasEnd = DateTime.TryParse(_model.EndDate, out var eDate);

        if (hasStart && hasEnd && eDate >= sDate)
        {
            var startMonth = new DateTime(sDate.Year, sDate.Month, 1);
            var endMonth = new DateTime(eDate.Year, eDate.Month, 1);
            int monthSpan = (endMonth.Year - startMonth.Year) * 12 + (endMonth.Month - startMonth.Month) + 1;

            if (monthSpan >= 2 && monthSpan <= 12)
            {
                return Enumerable.Range(0, monthSpan)
                    .Select(offset => startMonth.AddMonths(offset))
                    .ToList();
            }
        }

        DateTime anchor = hasEnd ? eDate : DateTime.UtcNow;
        if (_model.Applications.Count > 0)
        {
            var maxAppDate = _model.Applications.Max(a => a.CreatedAt);
            if (anchor > DateTime.UtcNow.AddMonths(1) && maxAppDate <= DateTime.UtcNow.AddMonths(1))
            {
                anchor = maxAppDate;
            }
        }

        return Enumerable.Range(0, 6)
            .Select(offset => new DateTime(anchor.Year, anchor.Month, 1).AddMonths(-(5 - offset)))
            .ToList();
    }

    private OfficialReceipt? FindMatchingReceipt(TenantTransactionDto tx)
    {
        if (_receiptById.TryGetValue(tx.Id, out var byId)) return byId;
        if (!string.IsNullOrWhiteSpace(tx.RefNo) && _receiptByOrNo.TryGetValue(tx.RefNo.Trim(), out var byOr)) return byOr;
        return null;
    }

    private TenantTransactionDto? FindMatchingTransactionForApp(ApplicationSummaryDto app)
    {
        foreach (var tx in _model.PaidTransactions)
        {
            if (tx.Id == app.Id) return tx;
            if (app.OrderOfPaymentId.HasValue && tx.Id == app.OrderOfPaymentId.Value) return tx;
            if (!string.IsNullOrWhiteSpace(app.OfficialReceiptNumber) &&
                string.Equals(tx.RefNo?.Trim(), app.OfficialReceiptNumber.Trim(), StringComparison.OrdinalIgnoreCase))
            {
                return tx;
            }
            if (!string.IsNullOrWhiteSpace(app.OpNumber) &&
                string.Equals(tx.RefNo?.Trim(), app.OpNumber.Trim(), StringComparison.OrdinalIgnoreCase))
            {
                return tx;
            }
        }
        return null;
    }

    private record DepositMetrics(
        decimal TotalCollected,
        decimal CashCollected,
        decimal CheckCollected,
        decimal OnlineCollected,
        decimal TotalDeposited,
        decimal UndepositedBalance,
        int UndepositedOrCount,
        decimal DstDeposited);

    private DepositMetrics ComputeDepositMetrics(IReadOnlyList<TenantTransactionDto> paidTx, decimal totalDst)
    {
        decimal totalCollected = paidTx.Sum(t => t.Amount);

        decimal undepositedAmount = 0m;
        int undepositedOrCount = 0;
        decimal cashCollected = 0m;
        decimal checkCollected = 0m;
        decimal onlineCollected = 0m;
        decimal undepositedDst = 0m;

        foreach (var tx in paidTx)
        {
            var r = FindMatchingReceipt(tx);
            if (r != null)
            {
                if (r.PaymentMethod == PaymentMethod.Check) checkCollected += tx.Amount;
                else if (r.PaymentMethod == PaymentMethod.Online) onlineCollected += tx.Amount;
                else cashCollected += tx.Amount;

                if (r.Status == ReceiptStatus.Issued)
                {
                    var b = ClassifyTransactionUacs(tx, r);
                    if (r.DepositId == null && r.DstDepositId == null)
                    {
                        undepositedAmount += tx.Amount;
                        undepositedOrCount++;
                        undepositedDst += b.Dst;
                    }
                    else if (r.DepositId != null && r.DstDepositId == null && b.Dst > 0m)
                    {
                        undepositedAmount += b.Dst;
                        undepositedOrCount++;
                        undepositedDst += b.Dst;
                    }
                    else if (r.DstDepositId != null && r.DepositId == null && tx.Amount > b.Dst)
                    {
                        undepositedAmount += Math.Max(0m, tx.Amount - b.Dst);
                        undepositedOrCount++;
                    }
                }
            }
            else
            {
                cashCollected += tx.Amount;
            }
        }

        decimal explicitDepositsSum = _model.BankDeposits.Sum(d => d.TotalAmount);
        decimal totalDeposited = Math.Max(explicitDepositsSum, Math.Max(0m, totalCollected - undepositedAmount));
        if (totalDeposited > totalCollected && totalCollected > 0m)
        {
            totalDeposited = totalCollected;
        }
        decimal finalUndeposited = Math.Max(0m, totalCollected - totalDeposited);
        decimal dstDeposited = Math.Max(0m, totalDst - undepositedDst);

        return new DepositMetrics(
            TotalCollected: totalCollected,
            CashCollected: cashCollected,
            CheckCollected: checkCollected,
            OnlineCollected: onlineCollected,
            TotalDeposited: totalDeposited,
            UndepositedBalance: finalUndeposited,
            UndepositedOrCount: undepositedOrCount,
            DstDeposited: dstDeposited);
    }

    private record UacsBreakdown(
        decimal PermitFees,
        decimal LicenseFees,
        decimal RegistrationFees,
        decimal ClearanceFees,
        decimal SupervisionFees,
        decimal SpectrumSuf,
        decimal ExamFees,
        decimal InspectionFees,
        decimal ProcessingFilingFees,
        decimal FinesPenalties,
        decimal SeminarFees,
        decimal NonOperatingIncome,
        decimal MiscellaneousIncome,
        decimal Dst,
        decimal OtherIncome,
        bool HasExplicitLineItems = false);

    private UacsClassificationResult ClassifyTransactionDetailed(TenantTransactionDto tx, OfficialReceipt? matchedOr = null)
    {
        matchedOr ??= FindMatchingReceipt(tx);
        return SoaUacsAccountMapper.ClassifyReceiptOrFallback(matchedOr, tx.Amount, tx.ServiceType, _model.UacsCatalog);
    }

    private Dictionary<string, (decimal Collected, decimal Deposited)> ComputeCollectedAndDepositedByUacsCode(
        IReadOnlyList<TenantTransactionDto> paidTx)
    {
        var totals = new Dictionary<string, (decimal Collected, decimal Deposited)>(StringComparer.OrdinalIgnoreCase);

        foreach (var tx in paidTx)
        {
            var matchedOr = FindMatchingReceipt(tx);
            bool isUndeposited = matchedOr != null && matchedOr.Status == ReceiptStatus.Issued && matchedOr.DepositId == null && matchedOr.DstDepositId == null;
            var detail = ClassifyTransactionDetailed(tx, matchedOr);

            foreach (var kvp in detail.AmountByUacsCode)
            {
                if (kvp.Value <= 0m) continue;
                totals.TryGetValue(kvp.Key, out var existing);
                totals[kvp.Key] = (
                    Collected: existing.Collected + kvp.Value,
                    Deposited: existing.Deposited + (isUndeposited ? 0m : kvp.Value));
            }
        }

        return totals;
    }

    private UacsBreakdown ClassifyTransactionUacs(TenantTransactionDto tx, OfficialReceipt? matchedOr = null)
    {
        var r = ClassifyTransactionDetailed(tx, matchedOr);
        return new UacsBreakdown(
            PermitFees: r.PermitFees,
            LicenseFees: r.LicenseFees,
            RegistrationFees: r.RegistrationFees,
            ClearanceFees: r.ClearanceFees,
            SupervisionFees: r.SupervisionFees,
            SpectrumSuf: r.SpectrumSuf,
            ExamFees: r.ExamFees,
            InspectionFees: r.InspectionFees,
            ProcessingFilingFees: r.ProcessingFilingFees,
            FinesPenalties: r.FinesPenalties,
            SeminarFees: r.SeminarFees,
            NonOperatingIncome: r.NonOperatingIncome,
            MiscellaneousIncome: r.MiscellaneousIncome,
            Dst: r.Dst,
            OtherIncome: r.OtherIncome,
            HasExplicitLineItems: r.HasExplicitLineItems);
    }

    private UacsBreakdown ComputeUacsTotals(IReadOnlyList<TenantTransactionDto> paidTx)
    {
        decimal permit = 0, license = 0, reg = 0, clear = 0, sup = 0, suf = 0, exam = 0;
        decimal insp = 0, proc = 0, fines = 0, sem = 0, nonOp = 0, misc = 0, dst = 0, other = 0;
        foreach (var tx in paidTx)
        {
            var b = ClassifyTransactionUacs(tx);
            permit += b.PermitFees;
            license += b.LicenseFees;
            reg += b.RegistrationFees;
            clear += b.ClearanceFees;
            sup += b.SupervisionFees;
            suf += b.SpectrumSuf;
            exam += b.ExamFees;
            insp += b.InspectionFees;
            proc += b.ProcessingFilingFees;
            fines += b.FinesPenalties;
            sem += b.SeminarFees;
            nonOp += b.NonOperatingIncome;
            misc += b.MiscellaneousIncome;
            dst += b.Dst;
            other += b.OtherIncome;
        }
        return new UacsBreakdown(permit, license, reg, clear, sup, suf, exam, insp, proc, fines, sem, nonOp, misc, dst, other);
    }

    private UacsBreakdown ComputeDepositedUacsTotals(IReadOnlyList<TenantTransactionDto> paidTx)
    {
        decimal permit = 0, license = 0, reg = 0, clear = 0, sup = 0, suf = 0, exam = 0;
        decimal insp = 0, proc = 0, fines = 0, sem = 0, nonOp = 0, misc = 0, dst = 0, other = 0;
        foreach (var tx in paidTx)
        {
            var r = FindMatchingReceipt(tx);
            if (r != null && r.Status == ReceiptStatus.Issued && r.DepositId == null && r.DstDepositId == null)
            {
                continue; // Undeposited receipt on hand
            }
            var b = ClassifyTransactionUacs(tx, r);
            permit += b.PermitFees;
            license += b.LicenseFees;
            reg += b.RegistrationFees;
            clear += b.ClearanceFees;
            sup += b.SupervisionFees;
            suf += b.SpectrumSuf;
            exam += b.ExamFees;
            insp += b.InspectionFees;
            proc += b.ProcessingFilingFees;
            fines += b.FinesPenalties;
            sem += b.SeminarFees;
            nonOp += b.NonOperatingIncome;
            misc += b.MiscellaneousIncome;
            dst += b.Dst;
            other += b.OtherIncome;
        }
        return new UacsBreakdown(permit, license, reg, clear, sup, suf, exam, insp, proc, fines, sem, nonOp, misc, dst, other);
    }

    private static void RenderSectionTitleRow(TableDescriptor table, uint colSpan, string title)
    {
        table.Cell().ColumnSpan(colSpan).Background("#1E293B").Border(0.6f).BorderColor(Colors.Black)
            .PaddingHorizontal(5).PaddingVertical(3)
            .Text(title).FontSize(7.2f).Bold().FontColor(Colors.White);
    }

    private static void RenderSectionTitleRow(TableCellDescriptor header, uint colSpan, string title)
    {
        header.Cell().ColumnSpan(colSpan).Background("#1E293B").Border(0.6f).BorderColor(Colors.Black)
            .PaddingHorizontal(5).PaddingVertical(3)
            .Text(title).FontSize(7.2f).Bold().FontColor(Colors.White);
    }

    private static void RenderTableHeaderCell(TableDescriptor table, string text, bool alignLeft = false)
    {
        var cell = table.Cell().Background("#E2E8F0").Border(0.5f).BorderColor(Colors.Black)
            .PaddingHorizontal(3).PaddingVertical(2.5f).AlignMiddle();
        if (alignLeft) cell.AlignLeft().Text(text).FontSize(6.5f).Bold();
        else cell.AlignCenter().Text(text).FontSize(6.5f).Bold();
    }

    private static void RenderTableHeaderCell(TableCellDescriptor header, string text, bool alignLeft = false)
    {
        var cell = header.Cell().Background("#E2E8F0").Border(0.5f).BorderColor(Colors.Black)
            .PaddingHorizontal(3).PaddingVertical(2.5f).AlignMiddle();
        if (alignLeft) cell.AlignLeft().Text(text).FontSize(6.5f).Bold();
        else cell.AlignCenter().Text(text).FontSize(6.5f).Bold();
    }

    private static void RenderBodyCell(TableDescriptor table, string text, bool alignLeft = false, bool alignRight = false, bool bold = false)
    {
        var cell = table.Cell().Border(0.4f).BorderColor("#94A3B8")
            .PaddingHorizontal(3).PaddingVertical(2f).AlignMiddle();

        IContainer aligned = alignLeft ? cell.AlignLeft() : alignRight ? cell.AlignRight() : cell.AlignCenter();
        var span = aligned.Text(text ?? string.Empty).FontSize(6.5f);
        if (bold) span.Bold();
    }

    private static void RenderTotalCell(TableDescriptor table, string text, uint colspan = 1, bool alignLeft = false, bool alignRight = false)
    {
        var cell = table.Cell().ColumnSpan(colspan).Background("#F1F5F9").Border(0.6f).BorderColor(Colors.Black)
            .PaddingHorizontal(3).PaddingVertical(2.5f).AlignMiddle();

        IContainer aligned = alignLeft ? cell.AlignLeft() : alignRight ? cell.AlignRight() : cell.AlignCenter();
        aligned.Text(text ?? string.Empty).FontSize(6.8f).Bold();
    }

    private (string Name, string Role) ResolveRegionalDirector(string defaultRole = "Regional Director")
    {
        var s = _model.Signatories;
        var name = !string.IsNullOrWhiteSpace(s?.RegionalDirectorName)
            ? s.RegionalDirectorName.Trim()
            : $"REGIONAL DIRECTOR — {_model.TenantName.ToUpperInvariant()}";
        var role = !string.IsNullOrWhiteSpace(s?.RegionalDirectorTitle)
            ? s.RegionalDirectorTitle.Trim()
            : defaultRole;
        return (name, role);
    }

    private (string Name, string Role) ResolveChiefEod(string defaultRole = "Chief, EOD / Chief, FAD")
    {
        var s = _model.Signatories;
        var name = !string.IsNullOrWhiteSpace(s?.ChiefEodName)
            ? s.ChiefEodName.Trim()
            : "CHIEF, ENFORCEMENT & OPERATIONS DIV.";
        var role = !string.IsNullOrWhiteSpace(s?.ChiefEodTitle)
            ? s.ChiefEodTitle.Trim()
            : defaultRole;
        return (name, role);
    }

    private (string Name, string Role) ResolveRegionalAccountant(string defaultRole = "Head, Accounting Unit (FAD)")
    {
        var s = _model.Signatories;
        var name = !string.IsNullOrWhiteSpace(s?.RegionalAccountantName)
            ? s.RegionalAccountantName.Trim()
            : "REGIONAL ACCOUNTANT III";
        var role = !string.IsNullOrWhiteSpace(s?.RegionalAccountantTitle)
            ? s.RegionalAccountantTitle.Trim()
            : defaultRole;
        return (name, role);
    }

    private (string Name, string Role) ResolveCollectingOfficer(string defaultRole = "Collecting Officer / Regional Cashier III")
    {
        var s = _model.Signatories;
        if (!string.IsNullOrWhiteSpace(s?.CollectingOfficerName))
        {
            var title = !string.IsNullOrWhiteSpace(s.CollectingOfficerTitle)
                ? s.CollectingOfficerTitle.Trim()
                : defaultRole;
            return (s.CollectingOfficerName.Trim(), title);
        }
        var fallbackRole = !string.IsNullOrWhiteSpace(s?.CollectingOfficerTitle)
            ? s.CollectingOfficerTitle.Trim()
            : defaultRole;
        return ResolvePreparedByCurrentOfficer(fallbackRole);
    }

    private (string Name, string Role) ResolveMisOfficer(string defaultRole = "MIS / Planning Officer")
    {
        var s = _model.Signatories;
        if (!string.IsNullOrWhiteSpace(s?.MisOfficerName))
        {
            var title = !string.IsNullOrWhiteSpace(s.MisOfficerTitle)
                ? s.MisOfficerTitle.Trim()
                : defaultRole;
            return (s.MisOfficerName.Trim(), title);
        }
        var fallbackRole = !string.IsNullOrWhiteSpace(s?.MisOfficerTitle)
            ? s.MisOfficerTitle.Trim()
            : defaultRole;
        return ResolvePreparedByCurrentOfficer(fallbackRole);
    }

    private (string Name, string Role) ResolveExamProctor(string defaultRole = "Authorized Examination Proctor")
    {
        var s = _model.Signatories;
        if (!string.IsNullOrWhiteSpace(s?.ExamProctorName))
        {
            var title = !string.IsNullOrWhiteSpace(s.ExamProctorTitle)
                ? s.ExamProctorTitle.Trim()
                : defaultRole;
            return (s.ExamProctorName.Trim(), title);
        }
        if (!string.IsNullOrWhiteSpace(s?.ChiefEodName))
        {
            var title = !string.IsNullOrWhiteSpace(s.ChiefEodTitle)
                ? s.ChiefEodTitle.Trim()
                : defaultRole;
            return (s.ChiefEodName.Trim(), title);
        }
        var fallbackTitle = !string.IsNullOrWhiteSpace(s?.ExamProctorTitle)
            ? s.ExamProctorTitle.Trim()
            : defaultRole;
        return ("REGIONAL EXAMINATION COMMITTEE", fallbackTitle);
    }

    private (string Name, string Role) ResolvePreparedByCurrentOfficer(string defaultRole)
    {
        var name = !string.IsNullOrWhiteSpace(_model.GeneratedBy) && !User.IsPlaceholderDisplayName(_model.GeneratedBy)
            ? _model.GeneratedBy.Trim()
            : "Authorized Regional Officer";
        var configuredMatchedTitle = EDGE.Application.Applications.Helpers.SignatoryTitleResolver.TryResolveConfiguredTitleForName(
            name,
            _model.Signatories);
        var role = !string.IsNullOrWhiteSpace(configuredMatchedTitle)
            ? configuredMatchedTitle
            : (!string.IsNullOrWhiteSpace(_model.GeneratedByTitle) && !User.IsPlaceholderDisplayName(_model.GeneratedByTitle)
                ? _model.GeneratedByTitle.Trim()
                : defaultRole);
        return (name, role);
    }

    private static string ResolveApplicationStaffDisplayName(
        ApplicationSummaryDto app,
        IssuedDocumentDetailSummaryDto? issuedDoc)
    {
        var candidates = new[]
        {
            app.EvaluatingOfficer,
            issuedDoc?.OriginalEvaluatorName,
            app.AssignedOfficerName,
            app.IssuingOfficer,
            issuedDoc?.IssuedByStaffName,
            app.AccountingOfficer,
            app.CashierOfficer
        };

        foreach (var candidate in candidates)
        {
            if (!string.IsNullOrWhiteSpace(candidate) && !User.IsPlaceholderDisplayName(candidate))
            {
                return candidate.Trim();
            }
        }

        if (app.Histories != null && app.Histories.Count > 0)
        {
            var latestStaff = app.Histories
                .OrderByDescending(h => h.Timestamp)
                .FirstOrDefault(h =>
                    !string.IsNullOrWhiteSpace(h.StaffName) &&
                    !User.IsPlaceholderDisplayName(h.StaffName) &&
                    !string.Equals(h.StaffRole, "Applicant", StringComparison.OrdinalIgnoreCase) &&
                    !string.Equals(h.StaffRole, "Client", StringComparison.OrdinalIgnoreCase));
            if (latestStaff != null)
            {
                return latestStaff.StaffName.Trim();
            }
        }

        return "—";
    }

    private static void ComposeSignatories(
        IContainer container,
        (string Label, string Name, string Role) left,
        (string Label, string Name, string Role) center,
        (string Label, string Name, string Role) right)
    {
        container.Border(0.6f).BorderColor("#94A3B8").Padding(6).Row(row =>
        {
            RenderSignatoryColumn(row.RelativeItem(), left.Label, left.Name, left.Role);
            row.ConstantItem(16);
            RenderSignatoryColumn(row.RelativeItem(), center.Label, center.Name, center.Role);
            row.ConstantItem(16);
            RenderSignatoryColumn(row.RelativeItem(), right.Label, right.Name, right.Role);
        });
    }

    private static void RenderSignatoryColumn(IContainer container, string label, string name, string role)
    {
        container.Column(c =>
        {
            c.Item().Text(label).FontSize(6.5f).Bold().FontColor("#475569");
            c.Item().PaddingTop(14).BorderBottom(0.7f).BorderColor(Colors.Black).PaddingBottom(1).AlignCenter()
                .Text(name.ToUpperInvariant()).FontSize(7.2f).Bold();
            c.Item().PaddingTop(1).AlignCenter().Text(role).FontSize(6.5f).FontColor("#334155");
        });
    }

    private static string FormatCurrency(decimal amount) => amount.ToString("N2", CultureInfo.InvariantCulture);

    private static string FormatZeroDash(decimal amount) => amount > 0m ? amount.ToString("N2", CultureInfo.InvariantCulture) : "—";

    private static string Truncate(string? value, int maxLen)
    {
        if (string.IsNullOrWhiteSpace(value)) return "—";
        var trimmed = value.Trim();
        return trimmed.Length <= maxLen ? trimmed : trimmed[..(maxLen - 1)] + "…";
    }

    private static void RenderLogo(IContainer container, byte[]? configuredBytes, string filename, string placeholderLabel)
    {
        ReportLogoRenderHelper.RenderLogo(container, configuredBytes, filename, placeholderLabel);
    }
}
