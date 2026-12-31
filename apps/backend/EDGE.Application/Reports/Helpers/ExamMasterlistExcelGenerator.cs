using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security;
using System.Text;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Reports.DTOs;

namespace EDGE.Application.Reports.Helpers;

/// <summary>
/// Generates a zero-dependency OOXML (.xlsx) Exam Masterlist workbook following the official
/// NTC 9_ExamMasterlist.xlsx layout and exam-class sequence:
///   - NTC Regional Header & Schedule Banner
///   - Grouped by Exam Type (Commercial RTG/PHN/RROC -> Amateur Class A/B/C/D -> Other)
///   - Alphabetically sorted examinees per group with ROOM # headers
///   - Columns: No. (Global) | Name | Sex | Signature | No. (Class Index)
///   - Bottom SUMMARY table (TYPE OF EXAMINATION | NUMBER OF EXAMINEE(S) | TOTAL with live SUM formula)
/// </summary>
public static class ExamMasterlistExcelGenerator
{
    public sealed record ExamineeRow(
        string ExamClass,
        string FullName,
        string Sex,
        string ReferenceNumber
    );

    public static int GetExamClassSortOrder(string examClass)
    {
        var u = (examClass ?? string.Empty).Trim().ToUpperInvariant();
        if (u.Contains("1RTG") || u.Contains("FIRST CLASS RADIOTELEGRAPH")) return 10;
        if (u.Contains("2RTG") || u.Contains("SECOND CLASS RADIOTELEGRAPH")) return 11;
        if (u.Contains("3RTG") || u.Contains("THIRD CLASS RADIOTELEGRAPH")) return 12;
        if (u.Contains("1PHN") || u.Contains("FIRST CLASS RADIOTELEPHONE")) return 20;
        if (u.Contains("2PHN") || u.Contains("SECOND CLASS RADIOTELEPHONE")) return 21;
        if (u.Contains("3PHN") || u.Contains("THIRD CLASS RADIOTELEPHONE")) return 22;
        if (u.Contains("AIRCRAFT") || u.Contains("RROC")) return 30;
        if (u.Contains("LAND MOBILE") || u.Contains("RLM")) return 31;
        if (u.Contains("SROP") || u.Contains("SPECIAL RADIO")) return 32;
        if (u.Contains("GROC") || u.Contains("GOVERNMENT")) return 33;
        if (u.Contains("CLASS A")) return 40;
        if (u.Contains("CLASS B")) return 41;
        if (u.Contains("CLASS C")) return 42;
        if (u.Contains("CLASS D")) return 43;
        if (u.Contains("AMATEUR")) return 49;
        return 90;
    }

    public static List<ExamineeRow> ExtractExaminees(IEnumerable<ApplicationSummaryDto> applications)
    {
        var list = new List<ExamineeRow>();
        foreach (var app in applications)
        {
            var appClass = !string.IsNullOrWhiteSpace(app.ServiceVariantName)
                ? app.ServiceVariantName!.Trim()
                : (!string.IsNullOrWhiteSpace(app.Element)
                    ? app.Element!.Trim()
                    : (!string.IsNullOrWhiteSpace(app.ServiceName) ? app.ServiceName!.Trim() : "Radio Operator Examination"));

            if (app.Applicants != null && app.Applicants.Count > 0)
            {
                foreach (var applicant in app.Applicants)
                {
                    var name = !string.IsNullOrWhiteSpace(applicant.Name)
                        ? applicant.Name.Trim()
                        : (app.FilingUser?.Name ?? app.PayorName ?? "Examinee");
                    var cls = !string.IsNullOrWhiteSpace(applicant.ServiceVariantName)
                        ? applicant.ServiceVariantName!.Trim()
                        : (!string.IsNullOrWhiteSpace(applicant.Element) ? applicant.Element!.Trim() : appClass);

                    list.Add(new ExamineeRow(
                        ExamClass: cls,
                        FullName: name.ToUpperInvariant(),
                        Sex: "—",
                        ReferenceNumber: app.ReferenceNumber ?? app.ApplicationNumber ?? string.Empty));
                }
            }
            else
            {
                var name = app.FilingUser?.Name ?? app.PayorName ?? "Examinee";
                list.Add(new ExamineeRow(
                    ExamClass: appClass,
                    FullName: name.ToUpperInvariant(),
                    Sex: "—",
                    ReferenceNumber: app.ReferenceNumber ?? app.ApplicationNumber ?? string.Empty));
            }
        }

        return list;
    }

    public static byte[] GenerateExcel(StatutoryReportDocumentData data)
    {
        var examinees = ExtractExaminees(data.Applications ?? new List<ApplicationSummaryDto>());
        var grouped = examinees
            .GroupBy(e => e.ExamClass, StringComparer.OrdinalIgnoreCase)
            .OrderBy(g => GetExamClassSortOrder(g.Key))
            .ThenBy(g => g.Key, StringComparer.OrdinalIgnoreCase)
            .Select(g => new
            {
                ExamClass = g.Key,
                Candidates = g.OrderBy(c => c.FullName, StringComparer.OrdinalIgnoreCase).ToList()
            })
            .ToList();

        var sheetXml = BuildWorksheetXml(data, grouped.Select(g => (g.ExamClass, g.Candidates)).ToList());

        using var ms = new MemoryStream();
        using (var archive = new ZipArchive(ms, ZipArchiveMode.Create, leaveOpen: true))
        {
            WriteEntry(archive, "[Content_Types].xml", ContentTypesXml);
            WriteEntry(archive, "_rels/.rels", RootRelsXml);
            WriteEntry(archive, "xl/workbook.xml", WorkbookXml);
            WriteEntry(archive, "xl/_rels/workbook.xml.rels", WorkbookRelsXml);
            WriteEntry(archive, "xl/styles.xml", StylesXml);
            WriteEntry(archive, "xl/worksheets/sheet1.xml", sheetXml);
        }

        return ms.ToArray();
    }

    private static string BuildWorksheetXml(
        StatutoryReportDocumentData data,
        List<(string ExamClass, List<ExamineeRow> Candidates)> groups)
    {
        var sb = new StringBuilder();
        var merges = new List<string>();

        sb.Append("""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>""");
        sb.Append("""<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">""");
        sb.Append("<cols>");
        sb.Append("""<col min="1" max="1" width="9" customWidth="1"/>""");
        sb.Append("""<col min="2" max="2" width="42" customWidth="1"/>""");
        sb.Append("""<col min="3" max="3" width="12" customWidth="1"/>""");
        sb.Append("""<col min="4" max="4" width="28" customWidth="1"/>""");
        sb.Append("""<col min="5" max="5" width="10" customWidth="1"/>""");
        sb.Append("</cols>");
        sb.Append("<sheetData>");

        int row = 1;

        void AddBannerRow(string text, int style)
        {
            sb.Append($"<row r=\"{row}\" ht=\"18\" customHeight=\"1\">");
            sb.Append(StringCell($"A{row}", text, style));
            sb.Append("</row>");
            merges.Add($"A{row}:E{row}");
            row++;
        }

        AddBannerRow("NATIONAL TELECOMMUNICATIONS COMMISSION", 1);
        if (!string.IsNullOrWhiteSpace(data.TenantName))
        {
            var officeLine = !string.IsNullOrWhiteSpace(data.RegionalOfficeAddress)
                ? $"{data.TenantName} — {data.RegionalOfficeAddress}"
                : data.TenantName;
            AddBannerRow(officeLine, 2);
        }
        AddBannerRow("MASTERLIST FOR COMMERCIAL AND NON-COMMERCIAL RADIO OPERATOR EXAMINATION", 1);
        AddBannerRow($"Schedule / Period: {data.Period}", 2);
        row++; // blank spacer

        int globalNo = 1;
        int roomNumber = 1;

        if (groups.Count == 0)
        {
            AddBannerRow("No examination candidates found for the selected schedule and filter.", 2);
            row++;
        }
        else
        {
            foreach (var grp in groups)
            {
                // Group / Room header banner
                sb.Append($"<row r=\"{row}\" ht=\"20\" customHeight=\"1\">");
                sb.Append(StringCell($"A{row}", grp.ExamClass, 3));
                sb.Append(StringCell($"B{row}", string.Empty, 3));
                sb.Append(StringCell($"C{row}", string.Empty, 3));
                sb.Append(StringCell($"D{row}", $"ROOM # {roomNumber}", 3));
                sb.Append(StringCell($"E{row}", string.Empty, 3));
                sb.Append("</row>");
                merges.Add($"A{row}:C{row}");
                merges.Add($"D{row}:E{row}");
                row++;

                // Column headers
                sb.Append($"<row r=\"{row}\" ht=\"19\" customHeight=\"1\">");
                sb.Append(StringCell($"A{row}", "No.", 4));
                sb.Append(StringCell($"B{row}", "Name", 4));
                sb.Append(StringCell($"C{row}", "Sex", 4));
                sb.Append(StringCell($"D{row}", "Signature", 4));
                sb.Append(StringCell($"E{row}", "No.", 4));
                sb.Append("</row>");
                row++;

                int classIdx = 1;
                foreach (var c in grp.Candidates)
                {
                    sb.Append($"<row r=\"{row}\" ht=\"18\" customHeight=\"1\">");
                    sb.Append(NumberCell($"A{row}", globalNo, 5));
                    sb.Append(StringCell($"B{row}", c.FullName, 6));
                    sb.Append(StringCell($"C{row}", c.Sex, 5));
                    sb.Append(StringCell($"D{row}", string.Empty, 5));
                    sb.Append(NumberCell($"E{row}", classIdx, 5));
                    sb.Append("</row>");
                    globalNo++;
                    classIdx++;
                    row++;
                }

                roomNumber++;
                row++; // blank separator between rooms
            }
        }

        // Bottom SUMMARY table
        sb.Append($"<row r=\"{row}\" ht=\"20\" customHeight=\"1\">");
        sb.Append(StringCell($"A{row}", "SUMMARY", 3));
        sb.Append(StringCell($"B{row}", string.Empty, 3));
        sb.Append(StringCell($"C{row}", string.Empty, 3));
        sb.Append(StringCell($"D{row}", string.Empty, 3));
        sb.Append(StringCell($"E{row}", string.Empty, 3));
        sb.Append("</row>");
        merges.Add($"A{row}:E{row}");
        row++;

        sb.Append($"<row r=\"{row}\" ht=\"19\" customHeight=\"1\">");
        sb.Append(StringCell($"A{row}", "TYPE OF EXAMINATION", 4));
        sb.Append(StringCell($"B{row}", string.Empty, 4));
        sb.Append(StringCell($"C{row}", string.Empty, 4));
        sb.Append(StringCell($"D{row}", "NUMBER OF EXAMINEE(S)", 4));
        sb.Append(StringCell($"E{row}", string.Empty, 4));
        sb.Append("</row>");
        merges.Add($"A{row}:C{row}");
        merges.Add($"D{row}:E{row}");
        row++;

        int summaryStartRow = row;
        if (groups.Count == 0)
        {
            sb.Append($"<row r=\"{row}\" ht=\"18\" customHeight=\"1\">");
            sb.Append(StringCell($"A{row}", "No examinees", 6));
            sb.Append(StringCell($"B{row}", string.Empty, 6));
            sb.Append(StringCell($"C{row}", string.Empty, 6));
            sb.Append(NumberCell($"D{row}", 0, 5));
            sb.Append(StringCell($"E{row}", string.Empty, 5));
            sb.Append("</row>");
            merges.Add($"A{row}:C{row}");
            merges.Add($"D{row}:E{row}");
            row++;
        }
        else
        {
            foreach (var grp in groups)
            {
                sb.Append($"<row r=\"{row}\" ht=\"18\" customHeight=\"1\">");
                sb.Append(StringCell($"A{row}", grp.ExamClass, 6));
                sb.Append(StringCell($"B{row}", string.Empty, 6));
                sb.Append(StringCell($"C{row}", string.Empty, 6));
                sb.Append(NumberCell($"D{row}", grp.Candidates.Count, 5));
                sb.Append(StringCell($"E{row}", string.Empty, 5));
                sb.Append("</row>");
                merges.Add($"A{row}:C{row}");
                merges.Add($"D{row}:E{row}");
                row++;
            }
        }
        int summaryEndRow = row - 1;

        // TOTAL row with live Excel SUM formula
        int totalExaminees = groups.Sum(g => g.Candidates.Count);
        sb.Append($"<row r=\"{row}\" ht=\"20\" customHeight=\"1\">");
        sb.Append(StringCell($"A{row}", "TOTAL", 4));
        sb.Append(StringCell($"B{row}", string.Empty, 4));
        sb.Append(StringCell($"C{row}", string.Empty, 4));
        sb.Append($"<c r=\"D{row}\" s=\"4\"><f>SUM(D{summaryStartRow}:D{summaryEndRow})</f><v>{totalExaminees}</v></c>");
        sb.Append(StringCell($"E{row}", string.Empty, 4));
        sb.Append("</row>");
        merges.Add($"A{row}:C{row}");
        merges.Add($"D{row}:E{row}");

        sb.Append("</sheetData>");
        if (merges.Count > 0)
        {
            sb.Append($"<mergeCells count=\"{merges.Count}\">");
            foreach (var m in merges)
            {
                sb.Append($"<mergeCell ref=\"{m}\"/>");
            }
            sb.Append("</mergeCells>");
        }
        sb.Append("</worksheet>");
        return sb.ToString();
    }

    private static string StringCell(string cellRef, string text, int styleIndex)
    {
        var escaped = SecurityElement.Escape(text ?? string.Empty) ?? string.Empty;
        return $"<c r=\"{cellRef}\" t=\"inlineStr\" s=\"{styleIndex}\"><is><t>{escaped}</t></is></c>";
    }

    private static string NumberCell(string cellRef, int value, int styleIndex)
    {
        return $"<c r=\"{cellRef}\" s=\"{styleIndex}\"><v>{value}</v></c>";
    }

    private static void WriteEntry(ZipArchive archive, string entryPath, string content)
    {
        var entry = archive.CreateEntry(entryPath, CompressionLevel.Optimal);
        using var writer = new StreamWriter(entry.Open(), new UTF8Encoding(false));
        writer.Write(content);
    }

    private const string ContentTypesXml = """
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>
""";

    private const string RootRelsXml = """
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>
""";

    private const string WorkbookXml = """
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Exam Masterlist" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>
""";

    private const string WorkbookRelsXml = """
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>
""";

    private const string StylesXml = """
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="3">
    <font><sz val="10"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2EFDA"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FF334155"/></left>
      <right style="thin"><color rgb="FF334155"/></right>
      <top style="thin"><color rgb="FF334155"/></top>
      <bottom style="thin"><color rgb="FF334155"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="7">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
  </cellXfs>
</styleSheet>
""";
}
