using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Xml.Linq;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Reports.DTOs;
using EDGE.Domain.Entities;

namespace EDGE.Infrastructure.Printing.Services;

/// <summary>
/// Zero-dependency OOXML (.xlsx) generator for the official ARTA Client Satisfaction Measurement
/// (CSM) Report matching template-csm-arta-form.xlsx (external sheet) with live Excel formulas,
/// styled headers, merged ranges, borders, and percentage number formatting.
/// </summary>
public sealed class ArtaCsmExcelGenerator : IArtaCsmExcelGenerator
{
    private static readonly XNamespace MainNs = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    private static readonly XNamespace RelNs = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    private static readonly XNamespace PkgRelNs = "http://schemas.openxmlformats.org/package/2006/relationships";
    private static readonly XNamespace CtNs = "http://schemas.openxmlformats.org/package/2006/content-types";

    // Style indexes matching BuildStylesXml():
    // 0: Default
    // 1: Title (Bold 14pt centered)
    // 2: Bold label
    // 3: Section banner (White bold on dark slate #1E293B)
    // 4: Table header (Bold centered on #E2E8F0 with thin borders)
    // 5: Table header left-aligned (Bold left on #E2E8F0 with thin borders)
    // 6: Data cell left-aligned (thin borders, wrap)
    // 7: Data cell centered integer (thin borders)
    // 8: Data cell centered percent 0.00% (thin borders)
    // 9: Highlight / Total left-aligned (Bold on #F1F5F9, thin borders)
    // 10: Highlight / Total centered integer (Bold on #F1F5F9, thin borders)
    // 11: Highlight / Total centered percent 0.00% (Bold on #F1F5F9, thin borders)
    // 12: Signatory name (Bold centered with bottom border)
    // 13: Signatory title (Centered)

    private sealed class SheetBuilder
    {
        private readonly SortedDictionary<int, SortedDictionary<int, XElement>> _rows = new();
        private readonly List<string> _merges = new();

        public void Merge(string rangeRef) => _merges.Add(rangeRef);

        public void SetText(int row, int col, string value, int style = 0)
        {
            string cellRef = CellRef(row, col);
            var cell = new XElement(MainNs + "c",
                new XAttribute("r", cellRef),
                new XAttribute("t", "inlineStr"),
                style > 0 ? new XAttribute("s", style) : null,
                new XElement(MainNs + "is",
                    new XElement(MainNs + "t",
                        new XAttribute(XNamespace.Xml + "space", "preserve"),
                        SanitizeXmlString(value ?? string.Empty))));
            PutCell(row, col, cell);
        }

        public void SetNumber(int row, int col, double value, int style = 7)
        {
            string cellRef = CellRef(row, col);
            var cell = new XElement(MainNs + "c",
                new XAttribute("r", cellRef),
                style > 0 ? new XAttribute("s", style) : null,
                new XElement(MainNs + "v", value.ToString(CultureInfo.InvariantCulture)));
            PutCell(row, col, cell);
        }

        public void SetFormulaNumber(int row, int col, string formula, double? cachedValue, int style = 8)
        {
            string cellRef = CellRef(row, col);
            var cell = new XElement(MainNs + "c",
                new XAttribute("r", cellRef),
                style > 0 ? new XAttribute("s", style) : null,
                new XElement(MainNs + "f", formula),
                cachedValue.HasValue
                    ? new XElement(MainNs + "v", cachedValue.Value.ToString(CultureInfo.InvariantCulture))
                    : null);
            PutCell(row, col, cell);
        }

        public void SetFormulaStringOrPercent(int row, int col, string formula, double? cachedFraction, string fallbackText, int style = 8)
        {
            string cellRef = CellRef(row, col);
            if (cachedFraction.HasValue)
            {
                var cell = new XElement(MainNs + "c",
                    new XAttribute("r", cellRef),
                    style > 0 ? new XAttribute("s", style) : null,
                    new XElement(MainNs + "f", formula),
                    new XElement(MainNs + "v", cachedFraction.Value.ToString(CultureInfo.InvariantCulture)));
                PutCell(row, col, cell);
            }
            else
            {
                var cell = new XElement(MainNs + "c",
                    new XAttribute("r", cellRef),
                    new XAttribute("t", "str"),
                    style > 0 ? new XAttribute("s", style) : null,
                    new XElement(MainNs + "f", formula),
                    new XElement(MainNs + "v", fallbackText));
                PutCell(row, col, cell);
            }
        }

        public void FillBlankRange(int row, int startCol, int endCol, int style)
        {
            for (int c = startCol; c <= endCol; c++)
            {
                if (_rows.TryGetValue(row, out var cols) && cols.ContainsKey(c)) continue;
                var cell = new XElement(MainNs + "c",
                    new XAttribute("r", CellRef(row, c)),
                    new XAttribute("s", style));
                PutCell(row, c, cell);
            }
        }

        private void PutCell(int row, int col, XElement cell)
        {
            if (!_rows.TryGetValue(row, out var cols))
            {
                cols = new SortedDictionary<int, XElement>();
                _rows[row] = cols;
            }
            cols[col] = cell;
        }

        public XDocument BuildWorksheetXml()
        {
            var colsEl = new XElement(MainNs + "cols",
                new XElement(MainNs + "col", new XAttribute("min", 1), new XAttribute("max", 1), new XAttribute("width", 28), new XAttribute("customWidth", 1)),
                new XElement(MainNs + "col", new XAttribute("min", 2), new XAttribute("max", 2), new XAttribute("width", 14), new XAttribute("customWidth", 1)),
                new XElement(MainNs + "col", new XAttribute("min", 3), new XAttribute("max", 3), new XAttribute("width", 14), new XAttribute("customWidth", 1)),
                new XElement(MainNs + "col", new XAttribute("min", 4), new XAttribute("max", 4), new XAttribute("width", 18), new XAttribute("customWidth", 1)),
                new XElement(MainNs + "col", new XAttribute("min", 5), new XAttribute("max", 5), new XAttribute("width", 14), new XAttribute("customWidth", 1)),
                new XElement(MainNs + "col", new XAttribute("min", 6), new XAttribute("max", 6), new XAttribute("width", 15), new XAttribute("customWidth", 1)),
                new XElement(MainNs + "col", new XAttribute("min", 7), new XAttribute("max", 7), new XAttribute("width", 16), new XAttribute("customWidth", 1)),
                new XElement(MainNs + "col", new XAttribute("min", 8), new XAttribute("max", 8), new XAttribute("width", 15), new XAttribute("customWidth", 1)),
                new XElement(MainNs + "col", new XAttribute("min", 9), new XAttribute("max", 9), new XAttribute("width", 15), new XAttribute("customWidth", 1)));

            var sheetData = new XElement(MainNs + "sheetData");
            foreach (var kvp in _rows)
            {
                var rowEl = new XElement(MainNs + "row", new XAttribute("r", kvp.Key));
                foreach (var cell in kvp.Value.Values)
                {
                    rowEl.Add(cell);
                }
                sheetData.Add(rowEl);
            }

            var worksheet = new XElement(MainNs + "worksheet",
                new XAttribute(XNamespace.Xmlns + "r", RelNs.NamespaceName),
                colsEl,
                sheetData);

            if (_merges.Count > 0)
            {
                var mergeCells = new XElement(MainNs + "mergeCells", new XAttribute("count", _merges.Count));
                foreach (var m in _merges)
                {
                    mergeCells.Add(new XElement(MainNs + "mergeCell", new XAttribute("ref", m)));
                }
                worksheet.Add(mergeCells);
            }

            worksheet.Add(new XElement(MainNs + "pageSetup",
                new XAttribute("paperSize", 9), // A4
                new XAttribute("orientation", "portrait"),
                new XAttribute("fitToWidth", 1),
                new XAttribute("fitToHeight", 0)));

            return new XDocument(new XDeclaration("1.0", "UTF-8", "yes"), worksheet);
        }

        public static string CellRef(int row, int col)
        {
            return $"{ColName(col)}{row}";
        }

        public static string ColName(int col)
        {
            var sb = new StringBuilder();
            int n = col;
            while (n > 0)
            {
                n--;
                sb.Insert(0, (char)('A' + (n % 26)));
                n /= 26;
            }
            return sb.ToString();
        }
    }

    public byte[] GenerateExcel(StatutoryReportDocumentData data)
    {
        var csm = data.ArtaCsmData ?? new ArtaCsmReportData();
        var sb = new SheetBuilder();

        // Row 1: Title
        sb.SetText(1, 1, "CLIENT SATISFACTION SURVEY", style: 1);
        sb.Merge("A1:I1");

        // Rows 3–5: Header metadata (matching template-csm-arta-form.xlsx)
        sb.SetText(3, 1, "Branch/Regional Office:", style: 2);
        sb.SetText(3, 2, string.IsNullOrWhiteSpace(data.TenantName) ? "National Telecommunications Commission" : data.TenantName, style: 2);
        sb.Merge("B3:I3");

        sb.SetText(4, 1, "Period Covered:", style: 2);
        sb.SetText(4, 2, data.Period, style: 2);
        sb.Merge("B4:I4");

        sb.SetText(5, 1, "Type of Service:", style: 2);
        sb.SetText(5, 2, $"{csm.TypeOfService} ({csm.ScopeLabel})", style: 2);
        sb.Merge("B5:I5");

        // Row 7: Demographic Profile banner
        sb.SetText(7, 1, "Demographic Profile", style: 3);
        sb.FillBlankRange(7, 2, 9, style: 3);
        sb.Merge("A7:I7");

        // Row 8: Demographic Profile headers
        sb.SetText(8, 1, "Age", style: 5);
        sb.SetText(8, 2, "Total", style: 4);
        sb.SetText(8, 4, "Sex", style: 5);
        sb.SetText(8, 5, "Total", style: 4);
        sb.SetText(8, 7, "Customer Type", style: 5);
        sb.FillBlankRange(8, 8, 8, style: 5);
        sb.Merge("G8:H8");
        sb.SetText(8, 9, "Total", style: 4);

        // Rows 9–14: Demographic rows
        for (int i = 0; i < csm.AgeBreakdown.Count; i++)
        {
            int r = 9 + i;
            sb.SetText(r, 1, csm.AgeBreakdown[i].Label, style: 6);
            sb.SetNumber(r, 2, csm.AgeBreakdown[i].Count, style: 7);
        }
        for (int i = 0; i < csm.SexBreakdown.Count; i++)
        {
            int r = 9 + i;
            sb.SetText(r, 4, csm.SexBreakdown[i].Label, style: 6);
            sb.SetNumber(r, 5, csm.SexBreakdown[i].Count, style: 7);
        }
        for (int i = 0; i < csm.CustomerTypeBreakdown.Count; i++)
        {
            int r = 9 + i;
            sb.SetText(r, 7, csm.CustomerTypeBreakdown[i].Label, style: 6);
            sb.FillBlankRange(r, 8, 8, style: 6);
            sb.Merge($"G{r}:H{r}");
            sb.SetNumber(r, 9, csm.CustomerTypeBreakdown[i].Count, style: 7);
        }

        // Row 16: External Services Availed
        int svcHeaderRow = 16;
        sb.SetText(svcHeaderRow, 1, "External Services Availed", style: 3);
        sb.FillBlankRange(svcHeaderRow, 2, 7, style: 3);
        sb.Merge($"A{svcHeaderRow}:G{svcHeaderRow}");
        sb.SetText(svcHeaderRow, 8, "Frequency", style: 4);
        sb.SetText(svcHeaderRow, 9, "Percentage", style: 4);

        int svcStartRow = svcHeaderRow + 1;
        int svcEndRow = svcStartRow + csm.ExternalServices.Count - 1;
        int totalServiceFreq = 0;
        foreach (var s in csm.ExternalServices) totalServiceFreq += s.Frequency;

        for (int i = 0; i < csm.ExternalServices.Count; i++)
        {
            int r = svcStartRow + i;
            var svc = csm.ExternalServices[i];
            sb.SetText(r, 1, svc.ServiceLabel, style: 6);
            sb.FillBlankRange(r, 2, 7, style: 6);
            sb.Merge($"A{r}:G{r}");
            sb.SetNumber(r, 8, svc.Frequency, style: 7);

            string pctFormula = $"IF(H{r}=0,\"\",H{r}/SUM($H${svcStartRow}:$H${svcEndRow}))";
            double? cachedFrac = svc.Frequency > 0 && totalServiceFreq > 0 ? svc.Frequency / (double)totalServiceFreq : null;
            sb.SetFormulaStringOrPercent(r, 9, pctFormula, cachedFrac, string.Empty, style: 8);
        }

        // Citizen's Charter Answers
        int ccHeaderRow = svcEndRow + 2;
        sb.SetText(ccHeaderRow, 1, "Citizen's Charter Answers", style: 3);
        sb.FillBlankRange(ccHeaderRow, 2, 7, style: 3);
        sb.Merge($"A{ccHeaderRow}:G{ccHeaderRow}");
        sb.SetText(ccHeaderRow, 8, "Responses", style: 4);
        sb.SetText(ccHeaderRow, 9, "Percentage", style: 4);

        int nextRow = ccHeaderRow + 1;
        nextRow = WriteCcSection(sb, nextRow, "CC1. Which of the following describes your awareness of the CC?", csm.Cc1Answers);
        nextRow = WriteCcSection(sb, nextRow, "CC2. If aware of CC, would you say that the CC of this office was…?", csm.Cc2Answers);
        nextRow = WriteCcSection(sb, nextRow, "CC3. If aware of CC, how much did the CC help you in your transaction?", csm.Cc3Answers);

        // SQD0 Section
        int sqd0HeaderRow = nextRow + 1;
        WriteSqdHeaders(sb, sqd0HeaderRow, string.Empty);
        int sqd0Row = sqd0HeaderRow + 1;
        WriteSqdDataRow(sb, sqd0Row, csm.Sqd0, isTotal: false);

        // Service Quality Dimensions (SQD1–SQD8 + Overall)
        int sqdHeaderRow = sqd0Row + 2;
        WriteSqdHeaders(sb, sqdHeaderRow, "Service Quality Dimensions");
        int sqdStartRow = sqdHeaderRow + 1;
        for (int i = 0; i < csm.SqdDimensions.Count; i++)
        {
            WriteSqdDataRow(sb, sqdStartRow + i, csm.SqdDimensions[i], isTotal: false);
        }
        int sqdEndRow = sqdStartRow + csm.SqdDimensions.Count - 1;
        int sqdOverallRow = sqdEndRow + 1;

        sb.SetText(sqdOverallRow, 1, "Overall", style: 9);
        sb.SetFormulaNumber(sqdOverallRow, 2, $"SUM(B{sqdStartRow}:B{sqdEndRow})", csm.SqdOverall.StronglyAgree, style: 10);
        sb.SetFormulaNumber(sqdOverallRow, 3, $"SUM(C{sqdStartRow}:C{sqdEndRow})", csm.SqdOverall.Agree, style: 10);
        sb.SetFormulaNumber(sqdOverallRow, 4, $"SUM(D{sqdStartRow}:D{sqdEndRow})", csm.SqdOverall.Neither, style: 10);
        sb.SetFormulaNumber(sqdOverallRow, 5, $"SUM(E{sqdStartRow}:E{sqdEndRow})", csm.SqdOverall.Disagree, style: 10);
        sb.SetFormulaNumber(sqdOverallRow, 6, $"SUM(F{sqdStartRow}:F{sqdEndRow})", csm.SqdOverall.StronglyDisagree, style: 10);
        sb.SetFormulaNumber(sqdOverallRow, 7, $"SUM(G{sqdStartRow}:G{sqdEndRow})", csm.SqdOverall.NotApplicable, style: 10);
        sb.SetFormulaNumber(sqdOverallRow, 8, $"SUM(B{sqdOverallRow}:G{sqdOverallRow})", csm.SqdOverall.TotalResponses, style: 10);
        double? overallFrac = csm.SqdOverall.OverallPercent.HasValue ? csm.SqdOverall.OverallPercent.Value / 100.0 : null;
        sb.SetFormulaStringOrPercent(
            sqdOverallRow,
            9,
            $"IF((H{sqdOverallRow}-G{sqdOverallRow})=0,\"N/A\",SUM(B{sqdOverallRow}:C{sqdOverallRow})/(H{sqdOverallRow}-G{sqdOverallRow}))",
            overallFrac,
            "N/A",
            style: 11);

        // Overall Score per Service
        int scoreBannerRow = sqdOverallRow + 3;
        sb.SetText(scoreBannerRow, 1, "Overall Score per Service", style: 3);
        sb.FillBlankRange(scoreBannerRow, 2, 9, style: 3);
        sb.Merge($"A{scoreBannerRow}:I{scoreBannerRow}");

        int scoreHeaderRow = scoreBannerRow + 1;
        sb.SetText(scoreHeaderRow, 1, "External Services Availed", style: 5);
        sb.FillBlankRange(scoreHeaderRow, 2, 8, style: 5);
        sb.Merge($"A{scoreHeaderRow}:H{scoreHeaderRow}");
        sb.SetText(scoreHeaderRow, 9, "Overall Rating", style: 4);

        int scoreRow = scoreHeaderRow + 1;
        foreach (var svc in csm.ExternalServices)
        {
            sb.SetText(scoreRow, 1, svc.ServiceLabel, style: 6);
            sb.FillBlankRange(scoreRow, 2, 8, style: 6);
            sb.Merge($"A{scoreRow}:H{scoreRow}");
            if (svc.OverallRatingPercent.HasValue)
            {
                sb.SetNumber(scoreRow, 9, svc.OverallRatingPercent.Value / 100.0, style: 8);
            }
            else
            {
                sb.SetText(scoreRow, 9, string.Empty, style: 7);
            }
            scoreRow++;
        }

        // Comments and Suggestions Received from Clients
        int commentsBannerRow = scoreRow + 1;
        sb.SetText(commentsBannerRow, 1, "Comments and Suggestions Received from Clients", style: 3);
        sb.FillBlankRange(commentsBannerRow, 2, 9, style: 3);
        sb.Merge($"A{commentsBannerRow}:I{commentsBannerRow}");

        int commentRow = commentsBannerRow + 1;
        if (csm.Comments.Count == 0)
        {
            sb.SetText(commentRow, 1, "No written comments or suggestions submitted for this period.", style: 6);
            sb.FillBlankRange(commentRow, 2, 9, style: 6);
            sb.Merge($"A{commentRow}:I{commentRow}");
            commentRow++;
        }
        else
        {
            int idx = 1;
            foreach (var cm in csm.Comments)
            {
                string line = $"{idx}. [{cm.CreatedAt:yyyy-MM-dd} | {cm.ServiceLabel} ({cm.Channel})] {cm.Comment}";
                sb.SetText(commentRow, 1, line, style: 6);
                sb.FillBlankRange(commentRow, 2, 9, style: 6);
                sb.Merge($"A{commentRow}:I{commentRow}");
                commentRow++;
                idx++;
            }
        }

        // Signatories (Prepared by / Certified Correct / Noted by)
        var (prepName, prepRole) = ResolvePreparedBy(data);
        var (certName, certRole) = ResolveCertifiedCorrect(data);
        var (notedName, notedRole) = ResolveNotedBy(data);

        int sigRow = commentRow + 2;
        sb.SetText(sigRow, 1, "Prepared by:", style: 2);
        sb.SetText(sigRow, 6, "Certified Correct:", style: 2);

        int sigNameRow = sigRow + 3;
        sb.SetText(sigNameRow, 1, prepName.ToUpperInvariant(), style: 12);
        sb.FillBlankRange(sigNameRow, 2, 4, style: 12);
        sb.Merge($"A{sigNameRow}:D{sigNameRow}");

        sb.SetText(sigNameRow, 6, certName.ToUpperInvariant(), style: 12);
        sb.FillBlankRange(sigNameRow, 7, 9, style: 12);
        sb.Merge($"F{sigNameRow}:I{sigNameRow}");

        int sigTitleRow = sigNameRow + 1;
        sb.SetText(sigTitleRow, 1, prepRole, style: 13);
        sb.Merge($"A{sigTitleRow}:D{sigTitleRow}");

        sb.SetText(sigTitleRow, 6, certRole, style: 13);
        sb.Merge($"F{sigTitleRow}:I{sigTitleRow}");

        int notedLabelRow = sigTitleRow + 2;
        sb.SetText(notedLabelRow, 3, "Noted by:", style: 2);

        int notedNameRow = notedLabelRow + 3;
        sb.SetText(notedNameRow, 3, notedName.ToUpperInvariant(), style: 12);
        sb.FillBlankRange(notedNameRow, 4, 7, style: 12);
        sb.Merge($"C{notedNameRow}:G{notedNameRow}");

        int notedTitleRow = notedNameRow + 1;
        sb.SetText(notedTitleRow, 3, notedRole, style: 13);
        sb.Merge($"C{notedTitleRow}:G{notedTitleRow}");

        // Package as valid OOXML .xlsx zip archive
        using var ms = new MemoryStream();
        using (var archive = new ZipArchive(ms, ZipArchiveMode.Create, leaveOpen: true))
        {
            WriteXmlEntry(archive, "[Content_Types].xml", BuildContentTypesXml());
            WriteXmlEntry(archive, "_rels/.rels", BuildRootRelsXml());
            WriteXmlEntry(archive, "xl/workbook.xml", BuildWorkbookXml());
            WriteXmlEntry(archive, "xl/_rels/workbook.xml.rels", BuildWorkbookRelsXml());
            WriteXmlEntry(archive, "xl/styles.xml", BuildStylesXml());
            WriteXmlEntry(archive, "xl/worksheets/sheet1.xml", sb.BuildWorksheetXml());
        }

        return ms.ToArray();
    }

    private static int WriteCcSection(SheetBuilder sb, int startRow, string question, IReadOnlyList<ArtaCsmCountRow> options)
    {
        int endRow = startRow + options.Count - 1;
        int total = 0;
        foreach (var o in options) total += o.Count;

        for (int i = 0; i < options.Count; i++)
        {
            int r = startRow + i;
            if (i == 0)
            {
                sb.SetText(r, 1, question, style: 6);
                sb.FillBlankRange(r, 2, 2, style: 6);
            }
            else
            {
                sb.FillBlankRange(r, 1, 2, style: 6);
            }

            sb.SetText(r, 3, options[i].Label, style: 6);
            sb.FillBlankRange(r, 4, 7, style: 6);
            sb.Merge($"C{r}:G{r}");

            sb.SetNumber(r, 8, options[i].Count, style: 7);
            string pctFormula = $"IF(H{r}=0,\"\",H{r}/SUM($H${startRow}:$H${endRow}))";
            double? frac = options[i].Count > 0 && total > 0 ? options[i].Count / (double)total : null;
            sb.SetFormulaStringOrPercent(r, 9, pctFormula, frac, string.Empty, style: 8);
        }

        sb.Merge($"A{startRow}:B{endRow}");
        return endRow + 1;
    }

    private static void WriteSqdHeaders(SheetBuilder sb, int row, string firstColTitle)
    {
        sb.SetText(row, 1, firstColTitle, style: 5);
        sb.SetText(row, 2, "Strongly Agree", style: 4);
        sb.SetText(row, 3, "Agree", style: 4);
        sb.SetText(row, 4, "Neither Agree nor Disagree", style: 4);
        sb.SetText(row, 5, "Disagree", style: 4);
        sb.SetText(row, 6, "Strongly Disagree", style: 4);
        sb.SetText(row, 7, "N/A", style: 4);
        sb.SetText(row, 8, "Total Responses", style: 4);
        sb.SetText(row, 9, "Overall", style: 4);
    }

    private static void WriteSqdDataRow(SheetBuilder sb, int row, ArtaCsmSqdRow data, bool isTotal)
    {
        int labelStyle = isTotal ? 9 : 6;
        int numStyle = isTotal ? 10 : 7;
        int pctStyle = isTotal ? 11 : 8;

        sb.SetText(row, 1, data.Label, style: labelStyle);
        sb.SetNumber(row, 2, data.StronglyAgree, style: numStyle);
        sb.SetNumber(row, 3, data.Agree, style: numStyle);
        sb.SetNumber(row, 4, data.Neither, style: numStyle);
        sb.SetNumber(row, 5, data.Disagree, style: numStyle);
        sb.SetNumber(row, 6, data.StronglyDisagree, style: numStyle);
        sb.SetNumber(row, 7, data.NotApplicable, style: numStyle);
        sb.SetFormulaNumber(row, 8, $"SUM(B{row}:G{row})", data.TotalResponses, style: numStyle);
        double? frac = data.OverallPercent.HasValue ? data.OverallPercent.Value / 100.0 : null;
        sb.SetFormulaStringOrPercent(
            row,
            9,
            $"IF((H{row}-G{row})=0,\"N/A\",SUM(B{row}:C{row})/(H{row}-G{row}))",
            frac,
            "N/A",
            style: pctStyle);
    }

    private static (string Name, string Role) ResolvePreparedBy(StatutoryReportDocumentData data)
    {
        var s = data.Signatories;
        if (!string.IsNullOrWhiteSpace(s?.MisOfficerName))
        {
            var title = !string.IsNullOrWhiteSpace(s.MisOfficerTitle) ? s.MisOfficerTitle.Trim() : "MIS / Planning Officer";
            return (s.MisOfficerName.Trim(), title);
        }
        var name = !string.IsNullOrWhiteSpace(data.GeneratedBy) && !User.IsPlaceholderDisplayName(data.GeneratedBy)
            ? data.GeneratedBy.Trim()
            : "Authorized Regional Officer";
        var role = !string.IsNullOrWhiteSpace(data.GeneratedByTitle) && !User.IsPlaceholderDisplayName(data.GeneratedByTitle)
            ? data.GeneratedByTitle.Trim()
            : "MIS / Planning Officer";
        return (name, role);
    }

    private static (string Name, string Role) ResolveCertifiedCorrect(StatutoryReportDocumentData data)
    {
        var s = data.Signatories;
        var name = !string.IsNullOrWhiteSpace(s?.ChiefEodName)
            ? s.ChiefEodName.Trim()
            : "CHIEF, ENFORCEMENT & OPERATIONS DIV.";
        var role = !string.IsNullOrWhiteSpace(s?.ChiefEodTitle)
            ? s.ChiefEodTitle.Trim()
            : "Chief, Enforcement & Operations Division";
        return (name, role);
    }

    private static (string Name, string Role) ResolveNotedBy(StatutoryReportDocumentData data)
    {
        var s = data.Signatories;
        var name = !string.IsNullOrWhiteSpace(s?.RegionalDirectorName)
            ? s.RegionalDirectorName.Trim()
            : $"REGIONAL DIRECTOR — {data.TenantName.ToUpperInvariant()}";
        var role = !string.IsNullOrWhiteSpace(s?.RegionalDirectorTitle)
            ? s.RegionalDirectorTitle.Trim()
            : "Regional Director";
        return (name, role);
    }

    private static void WriteXmlEntry(ZipArchive archive, string path, XDocument doc)
    {
        var entry = archive.CreateEntry(path, CompressionLevel.Optimal);
        using var stream = entry.Open();
        using var writer = new StreamWriter(stream, new UTF8Encoding(encoderShouldEmitUTF8Identifier: false));
        doc.Save(writer, SaveOptions.DisableFormatting);
    }

    private static XDocument BuildContentTypesXml() =>
        new(new XDeclaration("1.0", "UTF-8", "yes"),
            new XElement(CtNs + "Types",
                new XElement(CtNs + "Default", new XAttribute("Extension", "rels"), new XAttribute("ContentType", "application/vnd.openxmlformats-package.relationships+xml")),
                new XElement(CtNs + "Default", new XAttribute("Extension", "xml"), new XAttribute("ContentType", "application/xml")),
                new XElement(CtNs + "Override", new XAttribute("PartName", "/xl/workbook.xml"), new XAttribute("ContentType", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml")),
                new XElement(CtNs + "Override", new XAttribute("PartName", "/xl/worksheets/sheet1.xml"), new XAttribute("ContentType", "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml")),
                new XElement(CtNs + "Override", new XAttribute("PartName", "/xl/styles.xml"), new XAttribute("ContentType", "application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"))));

    private static XDocument BuildRootRelsXml() =>
        new(new XDeclaration("1.0", "UTF-8", "yes"),
            new XElement(PkgRelNs + "Relationships",
                new XElement(PkgRelNs + "Relationship",
                    new XAttribute("Id", "rId1"),
                    new XAttribute("Type", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"),
                    new XAttribute("Target", "xl/workbook.xml"))));

    private static XDocument BuildWorkbookXml() =>
        new(new XDeclaration("1.0", "UTF-8", "yes"),
            new XElement(MainNs + "workbook",
                new XAttribute(XNamespace.Xmlns + "r", RelNs.NamespaceName),
                new XElement(MainNs + "sheets",
                    new XElement(MainNs + "sheet",
                        new XAttribute("name", "external"),
                        new XAttribute("sheetId", 1),
                        new XAttribute(RelNs + "id", "rId1")))));

    private static XDocument BuildWorkbookRelsXml() =>
        new(new XDeclaration("1.0", "UTF-8", "yes"),
            new XElement(PkgRelNs + "Relationships",
                new XElement(PkgRelNs + "Relationship",
                    new XAttribute("Id", "rId1"),
                    new XAttribute("Type", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet"),
                    new XAttribute("Target", "worksheets/sheet1.xml")),
                new XElement(PkgRelNs + "Relationship",
                    new XAttribute("Id", "rId2"),
                    new XAttribute("Type", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles"),
                    new XAttribute("Target", "styles.xml"))));

    private static XDocument BuildStylesXml()
    {
        return new XDocument(new XDeclaration("1.0", "UTF-8", "yes"),
            new XElement(MainNs + "styleSheet",
                // Fonts: 0=Normal, 1=Title 14pt Bold, 2=Bold 10pt, 3=Bold White 10pt
                new XElement(MainNs + "fonts", new XAttribute("count", 4),
                    new XElement(MainNs + "font",
                        new XElement(MainNs + "sz", new XAttribute("val", 10)),
                        new XElement(MainNs + "name", new XAttribute("val", "Arial"))),
                    new XElement(MainNs + "font",
                        new XElement(MainNs + "b"),
                        new XElement(MainNs + "sz", new XAttribute("val", 14)),
                        new XElement(MainNs + "name", new XAttribute("val", "Arial"))),
                    new XElement(MainNs + "font",
                        new XElement(MainNs + "b"),
                        new XElement(MainNs + "sz", new XAttribute("val", 10)),
                        new XElement(MainNs + "name", new XAttribute("val", "Arial"))),
                    new XElement(MainNs + "font",
                        new XElement(MainNs + "b"),
                        new XElement(MainNs + "sz", new XAttribute("val", 10)),
                        new XElement(MainNs + "color", new XAttribute("rgb", "FFFFFFFF")),
                        new XElement(MainNs + "name", new XAttribute("val", "Arial")))),
                // Fills: 0=None, 1=Gray125, 2=DarkSlate #1E293B, 3=Header #E2E8F0, 4=Total #F1F5F9
                new XElement(MainNs + "fills", new XAttribute("count", 5),
                    new XElement(MainNs + "fill", new XElement(MainNs + "patternFill", new XAttribute("patternType", "none"))),
                    new XElement(MainNs + "fill", new XElement(MainNs + "patternFill", new XAttribute("patternType", "gray125"))),
                    new XElement(MainNs + "fill",
                        new XElement(MainNs + "patternFill", new XAttribute("patternType", "solid"),
                            new XElement(MainNs + "fgColor", new XAttribute("rgb", "FF1E293B")))),
                    new XElement(MainNs + "fill",
                        new XElement(MainNs + "patternFill", new XAttribute("patternType", "solid"),
                            new XElement(MainNs + "fgColor", new XAttribute("rgb", "FFE2E8F0")))),
                    new XElement(MainNs + "fill",
                        new XElement(MainNs + "patternFill", new XAttribute("patternType", "solid"),
                            new XElement(MainNs + "fgColor", new XAttribute("rgb", "FFF1F5F9"))))),
                // Borders: 0=None, 1=Thin all around, 2=Bottom thin only
                new XElement(MainNs + "borders", new XAttribute("count", 3),
                    new XElement(MainNs + "border"),
                    new XElement(MainNs + "border",
                        new XElement(MainNs + "left", new XAttribute("style", "thin")),
                        new XElement(MainNs + "right", new XAttribute("style", "thin")),
                        new XElement(MainNs + "top", new XAttribute("style", "thin")),
                        new XElement(MainNs + "bottom", new XAttribute("style", "thin"))),
                    new XElement(MainNs + "border",
                        new XElement(MainNs + "bottom", new XAttribute("style", "thin")))),
                new XElement(MainNs + "cellStyleXfs", new XAttribute("count", 1),
                    new XElement(MainNs + "xf", new XAttribute("numFmtId", 0), new XAttribute("fontId", 0), new XAttribute("fillId", 0), new XAttribute("borderId", 0))),
                // cellXfs (styles 0..13)
                new XElement(MainNs + "cellXfs", new XAttribute("count", 14),
                    // 0: Default
                    BuildXf(0, 0, 0, 0),
                    // 1: Title centered
                    BuildXf(0, 1, 0, 0, "center", "center", wrap: false),
                    // 2: Bold label
                    BuildXf(0, 2, 0, 0, "left", "center", wrap: false),
                    // 3: Section banner
                    BuildXf(0, 3, 2, 1, "left", "center", wrap: false),
                    // 4: Table header centered
                    BuildXf(0, 2, 3, 1, "center", "center", wrap: true),
                    // 5: Table header left
                    BuildXf(0, 2, 3, 1, "left", "center", wrap: true),
                    // 6: Data left
                    BuildXf(0, 0, 0, 1, "left", "center", wrap: true),
                    // 7: Data centered integer
                    BuildXf(1, 0, 0, 1, "center", "center", wrap: false),
                    // 8: Data centered percent (numFmtId 10 = 0.00%)
                    BuildXf(10, 0, 0, 1, "center", "center", wrap: false),
                    // 9: Total left
                    BuildXf(0, 2, 4, 1, "left", "center", wrap: true),
                    // 10: Total centered integer
                    BuildXf(1, 2, 4, 1, "center", "center", wrap: false),
                    // 11: Total centered percent
                    BuildXf(10, 2, 4, 1, "center", "center", wrap: false),
                    // 12: Signatory name
                    BuildXf(0, 2, 0, 2, "center", "center", wrap: false),
                    // 13: Signatory title
                    BuildXf(0, 0, 0, 0, "center", "center", wrap: false))));
    }

    private static XElement BuildXf(int numFmtId, int fontId, int fillId, int borderId, string? hAlign = null, string? vAlign = null, bool wrap = false)
    {
        var xf = new XElement(MainNs + "xf",
            new XAttribute("numFmtId", numFmtId),
            new XAttribute("fontId", fontId),
            new XAttribute("fillId", fillId),
            new XAttribute("borderId", borderId),
            new XAttribute("xfId", 0),
            numFmtId > 0 ? new XAttribute("applyNumberFormat", 1) : null,
            fontId > 0 ? new XAttribute("applyFont", 1) : null,
            fillId > 0 ? new XAttribute("applyFill", 1) : null,
            borderId > 0 ? new XAttribute("applyBorder", 1) : null,
            hAlign != null || vAlign != null || wrap ? new XAttribute("applyAlignment", 1) : null);

        if (hAlign != null || vAlign != null || wrap)
        {
            xf.Add(new XElement(MainNs + "alignment",
                hAlign != null ? new XAttribute("horizontal", hAlign) : null,
                vAlign != null ? new XAttribute("vertical", vAlign) : null,
                wrap ? new XAttribute("wrapText", 1) : null));
        }

        return xf;
    }

    private static string SanitizeXmlString(string input)
    {
        var sb = new StringBuilder(input.Length);
        foreach (char ch in input)
        {
            if (ch == 0x9 || ch == 0xA || ch == 0xD || (ch >= 0x20 && ch <= 0xD7FF) || (ch >= 0xE000 && ch <= 0xFFFD))
            {
                sb.Append(ch);
            }
        }
        return sb.ToString();
    }
}
