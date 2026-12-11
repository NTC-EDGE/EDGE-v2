using EDGE.Application.Reports.DTOs;

namespace EDGE.Application.Common.Interfaces;

/// <summary>
/// Generates the official ARTA Client Satisfaction Measurement (CSM) Excel workbook (.xlsx)
/// matching template-csm-arta-form.xlsx (external sheet).
/// </summary>
public interface IArtaCsmExcelGenerator
{
    byte[] GenerateExcel(StatutoryReportDocumentData data);
}
