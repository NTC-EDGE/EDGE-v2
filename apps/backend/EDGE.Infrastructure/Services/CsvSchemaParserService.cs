using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Applications.Commands.SubmitApplication;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Common.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;

namespace EDGE.Infrastructure.Services;

public class CsvSchemaParserService : ICsvSchemaParserService
{
    private readonly IFormRepository _formRepository;

    public CsvSchemaParserService(IFormRepository formRepository)
    {
        _formRepository = formRepository;
    }

    public async Task<CsvValidationResultDto> ParseAndValidateCsvAsync(Stream csvStream, Guid? serviceId = null, CancellationToken cancellationToken = default)
    {
        var content = await ReadCsvTextWithEncodingFallbackAsync(csvStream, cancellationToken);
        var records = ParseCsvRecords(content);
        var result = new CsvValidationResultDto();

        if (records.Count <= 1)
        {
            return result;
        }

        Form? form = null;
        if (serviceId.HasValue)
        {
            form = await _formRepository.GetFormByServiceIdAsync(serviceId.Value, cancellationToken);
        }

        var headers = records[0];

        for (int i = 1; i < records.Count; i++)
        {
            var cols = records[i];
            var rowData = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            for (int h = 0; h < headers.Length && h < cols.Length; h++)
            {
                rowData[headers[h]] = cols[h];
            }

            var firstName = GetValue(rowData, "First Name", "FirstName", "First_Name");
            var lastName = GetValue(rowData, "Last Name", "LastName", "Surname");
            var middleName = GetValue(rowData, "Middle Name", "MiddleName", "Middle_Name");
            var suffix = GetValue(rowData, "Suffix");
            var birthDateStr = GetValue(rowData, "Date of Birth", "BirthDate", "DOB", "Birth Date");
            var sex = GetValue(rowData, "Sex", "Gender");
            var nationality = GetValue(rowData, "Nationality", "Citizenship");
            var email = GetValue(rowData, "Email", "Email Address", "EmailAddress");
            var contactNo = GetValue(rowData, "Contact Number", "ContactNumber", "Phone", "Contact No");
            var schoolAttended = GetValue(rowData, "School Name", "School Attended", "Education / School Attended", "Education", "School");
            var courseDegree = GetValue(rowData, "Course / Degree", "Course/Degree", "Course", "Degree");
            var yearGraduated = GetValue(rowData, "Year Graduated", "YearGraduated", "Graduation Year");
            var specialOrderNo = GetValue(rowData, "Special Order (SO) Number", "Special Order (SO) No", "Special Order No", "SO Number", "SpecialOrderNo");
            
            var street = GetValue(rowData, "Street", "Street/Zone", "Address");
            var barangay = GetValue(rowData, "Barangay");
            var city = GetValue(rowData, "City", "Municipality");
            var province = GetValue(rowData, "Province");
            var region = GetValue(rowData, "Region");
            var zipCode = GetValue(rowData, "Zip Code", "ZipCode", "Postal Code");
            var fullAddress = string.Join(", ", new[] { street, barangay, city, province, region, zipCode }.Where(s => !string.IsNullOrWhiteSpace(s))).Trim();
            if (string.IsNullOrWhiteSpace(fullAddress))
            {
                fullAddress = GetValue(rowData, "Address");
            }

            var applicantName = $"{firstName} {lastName}".Trim();
            if (string.IsNullOrWhiteSpace(applicantName))
            {
                applicantName = $"Row {i} Applicant";
            }

            var appType = GetValue(rowData, "Application Type", "ApplicationType", "Exam Category");
            var examineeType = GetValue(rowData, "Examinee Type", "ExamineeType");

            var remarks = new List<string>();
            var isValid = true;

            // 1. Validate Core Biographical Fields
            if (string.IsNullOrWhiteSpace(firstName))
            {
                isValid = false;
                remarks.Add("First Name is required.");
            }

            if (string.IsNullOrWhiteSpace(lastName))
            {
                isValid = false;
                remarks.Add("Last Name is required.");
            }

            string formattedBirthDate = string.Empty;
            if (string.IsNullOrWhiteSpace(birthDateStr))
            {
                isValid = false;
                remarks.Add("Date of Birth is required.");
            }
            else
            {
                string[] dateFormats = { "M/d/yyyy", "MM/dd/yyyy", "yyyy-MM-dd", "yyyy/MM/dd", "d/M/yyyy", "M-d-yyyy", "MM-dd-yyyy", "d-M-yyyy", "d MMM yyyy", "MMM d, yyyy" };
                if (DateTime.TryParseExact(birthDateStr, dateFormats, CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsedDate) ||
                    DateTime.TryParse(birthDateStr, CultureInfo.InvariantCulture, DateTimeStyles.None, out parsedDate) ||
                    DateTime.TryParse(birthDateStr, out parsedDate))
                {
                    formattedBirthDate = parsedDate.ToString("yyyy-MM-dd");
                }
                else
                {
                    isValid = false;
                    remarks.Add($"Invalid birth date format: '{birthDateStr}'.");
                }
            }

            // 2. Validate Form Builder Fields (sf.IsRequired == true)
            var formFieldValues = new List<FormFieldValueSubmissionDto>();
            if (form != null)
            {
                var sectionFields = form.Sections
                    .SelectMany(s => s.SectionFields)
                    .Where(sf => sf.Field != null && !string.IsNullOrWhiteSpace(sf.Field.Label));

                foreach (var sf in sectionFields)
                {
                    var f = sf.Field!;
                    
                    // Skip non-importable & system-assigned fields
                    if (IsNonImportableField(f.Label) ||
                        string.Equals(f.FieldType, "signature", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(f.FieldType, "checkbox", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(f.FieldType, "file", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(f.FieldType, "system", StringComparison.OrdinalIgnoreCase))
                    {
                        continue;
                    }

                    // Expand Bulk Spreadsheet sub-columns into compact spreadsheet envelope
                    if (TabularFieldPayloadHelper.IsSpreadsheetFieldType(f.FieldType))
                    {
                        var colsDef = TabularFieldPayloadHelper.ExtractColumnDefinitionsFromValidationRules(f.ValidationRules);
                        if (colsDef.Count > 0)
                        {
                            var cellValues = colsDef.Select(c => GetValue(rowData, c.Label, c.Key)).ToList();
                            if (cellValues.Any(v => !string.IsNullOrWhiteSpace(v)))
                            {
                                var envelope = new
                                {
                                    __format = "spreadsheet",
                                    version = 1,
                                    columns = colsDef.Select(c => new { key = c.Key, label = c.Label }).ToList(),
                                    rows = new List<List<string>> { cellValues }
                                };
                                formFieldValues.Add(new FormFieldValueSubmissionDto
                                {
                                    FieldId = f.Id,
                                    FieldLabel = f.Label,
                                    Value = System.Text.Json.JsonSerializer.Serialize(envelope)
                                });
                            }
                            else if (sf.IsRequired)
                            {
                                isValid = false;
                                remarks.Add($"Required field '{f.Label}' is missing.");
                            }
                            continue;
                        }
                    }

                    // Extract value from rowData matching Label or Aliases
                    var val = GetValue(rowData, f.Label, MapHeaderAlias(f.Label));
                    
                    // Composite / Derived field helpers
                    if (string.IsNullOrWhiteSpace(val))
                    {
                        if (f.Label.Contains("Full Name", StringComparison.OrdinalIgnoreCase)) val = applicantName;
                        else if (f.Label.Contains("Birth", StringComparison.OrdinalIgnoreCase)) val = formattedBirthDate;
                        else if (f.Label.Contains("Address", StringComparison.OrdinalIgnoreCase)) val = fullAddress;
                        else if (f.Label.Contains("Course", StringComparison.OrdinalIgnoreCase) || f.Label.Contains("Degree", StringComparison.OrdinalIgnoreCase)) val = courseDegree;
                        else if (f.Label.Contains("Graduated", StringComparison.OrdinalIgnoreCase) || f.Label.Contains("Year", StringComparison.OrdinalIgnoreCase)) val = yearGraduated;
                        else if (f.Label.Contains("Special Order", StringComparison.OrdinalIgnoreCase) || f.Label.Contains("SO Number", StringComparison.OrdinalIgnoreCase)) val = specialOrderNo;
                        else if (f.Label.Contains("School", StringComparison.OrdinalIgnoreCase) || f.Label.Contains("Education", StringComparison.OrdinalIgnoreCase)) val = schoolAttended;
                        else if (f.Label.Contains("Sex", StringComparison.OrdinalIgnoreCase) || f.Label.Contains("Gender", StringComparison.OrdinalIgnoreCase)) val = sex;
                        else if (f.Label.Contains("Nationality", StringComparison.OrdinalIgnoreCase) || f.Label.Contains("Citizenship", StringComparison.OrdinalIgnoreCase)) val = nationality;
                        else if (f.Label.Contains("Zip", StringComparison.OrdinalIgnoreCase)) val = zipCode;
                        else if (f.Label.Contains("Email", StringComparison.OrdinalIgnoreCase)) val = email;
                    }

                    bool isFieldRequired = sf.IsRequired;
                    if (f.Label.Contains("Education", StringComparison.OrdinalIgnoreCase) || f.Label.Contains("School", StringComparison.OrdinalIgnoreCase))
                    {
                        isFieldRequired = false; // School Attended is optional in bulk spreadsheets
                    }

                    if (isFieldRequired && string.IsNullOrWhiteSpace(val))
                    {
                        isValid = false;
                        remarks.Add($"Required field '{f.Label}' is missing.");
                    }
                    else if (!string.IsNullOrWhiteSpace(val))
                    {
                        formFieldValues.Add(new FormFieldValueSubmissionDto
                        {
                            FieldId = f.Id,
                            FieldLabel = f.Label,
                            Value = val
                        });
                    }
                }
            }

            // Guarantee that per-applicant form fields (examCategory, examineeType) are always
            // present in FormFieldValues, even if the form field label alias lookup missed them.
            if (form != null && !string.IsNullOrWhiteSpace(appType))
            {
                var examCategoryField = form.Sections
                    .SelectMany(s => s.SectionFields)
                    .FirstOrDefault(sf => sf.Field != null &&
                        (sf.Field.Label.Contains("Exam Category", StringComparison.OrdinalIgnoreCase) ||
                         sf.Field.Label.Contains("Application Type", StringComparison.OrdinalIgnoreCase)))?.Field;

                if (examCategoryField != null && !formFieldValues.Any(f => f.FieldId == examCategoryField.Id))
                {
                    formFieldValues.Add(new FormFieldValueSubmissionDto
                    {
                        FieldId = examCategoryField.Id,
                        FieldLabel = examCategoryField.Label,
                        Value = appType.Trim()
                    });
                }
            }

            if (form != null && !string.IsNullOrWhiteSpace(examineeType))
            {
                var examineeTypeField = form.Sections
                    .SelectMany(s => s.SectionFields)
                    .FirstOrDefault(sf => sf.Field != null &&
                        sf.Field.Label.Contains("Examinee Type", StringComparison.OrdinalIgnoreCase))?.Field;

                if (examineeTypeField != null && !formFieldValues.Any(f => f.FieldId == examineeTypeField.Id))
                {
                    formFieldValues.Add(new FormFieldValueSubmissionDto
                    {
                        FieldId = examineeTypeField.Id,
                        FieldLabel = examineeTypeField.Label,
                        Value = examineeType.Trim()
                    });
                }
            }

            var mappedApplicant = new ApplicantSubmissionDto
            {
                FirstName = firstName,
                LastName = lastName,
                Email = string.IsNullOrWhiteSpace(email) ? $"{firstName.ToLowerInvariant().Replace(" ", "")}.{lastName.ToLowerInvariant().Replace(" ", "")}@imported.com" : email,
                ContactNumber = string.IsNullOrWhiteSpace(contactNo) ? "09000000000" : contactNo,
                Address = fullAddress,
                BirthDate = !string.IsNullOrWhiteSpace(formattedBirthDate) && DateOnly.TryParse(formattedBirthDate, out var bDate) ? bDate : new DateOnly(1995, 1, 1),
                FormFieldValues = formFieldValues
            };

            var rowPreview = new CsvRowPreviewDto
            {
                RowNumber = i,
                Status = isValid ? "Valid" : "Invalid",
                ApplicantName = applicantName,
                ApplicationType = appType,
                ExamineeType = examineeType,
                ValidationRemarks = isValid ? "Ready for import" : string.Join("; ", remarks),
                Applicant = mappedApplicant,
                RawRowData = rowData
            };

            result.Rows.Add(rowPreview);
        }

        result.TotalRows = result.Rows.Count;
        result.ValidCount = result.Rows.Count(r => r.Status == "Valid");
        result.InvalidCount = result.Rows.Count(r => r.Status == "Invalid");

        return result;
    }

    /// <summary>
    /// Reads CSV bytes using strict UTF-8 decoding first (stripping UTF-8 BOM if present),
    /// and falls back to Windows-1252 / Latin-1 when Excel exports ANSI CSVs containing Ñ/ñ or accented characters.
    /// </summary>
    private static async Task<string> ReadCsvTextWithEncodingFallbackAsync(Stream csvStream, CancellationToken cancellationToken)
    {
        using var ms = new MemoryStream();
        await csvStream.CopyToAsync(ms, cancellationToken);
        var bytes = ms.ToArray();

        if (bytes.Length == 0)
        {
            return string.Empty;
        }

        int offset = 0;
        if (bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF)
        {
            offset = 3;
        }

        try
        {
            var strictUtf8 = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);
            return strictUtf8.GetString(bytes, offset, bytes.Length - offset);
        }
        catch (DecoderFallbackException)
        {
            return DecodeWindows1252(bytes, offset);
        }
    }

    private static string DecodeWindows1252(byte[] bytes, int offset)
    {
        var sb = new StringBuilder(bytes.Length - offset);
        for (int i = offset; i < bytes.Length; i++)
        {
            byte b = bytes[i];
            sb.Append(b switch
            {
                0x80 => '\u20AC', // €
                0x82 => '\u201A',
                0x83 => '\u0192',
                0x84 => '\u201E',
                0x85 => '\u2026', // …
                0x86 => '\u2020',
                0x87 => '\u2021',
                0x88 => '\u02C6',
                0x89 => '\u2030',
                0x8A => '\u0160',
                0x8B => '\u2039',
                0x8C => '\u0152',
                0x8E => '\u017D',
                0x91 => '\u2018', // ‘
                0x92 => '\u2019', // ’
                0x93 => '\u201C', // “
                0x94 => '\u201D', // ”
                0x95 => '\u2022', // •
                0x96 => '\u2013', // –
                0x97 => '\u2014', // —
                0x98 => '\u02DC',
                0x99 => '\u2122', // ™
                0x9A => '\u0161',
                0x9B => '\u203A',
                0x9C => '\u0153',
                0x9E => '\u017E',
                0x9F => '\u0178',
                _ => (char)b // Latin-1 maps 0x00..0x7F and 0xA0..0xFF directly (including Ñ=0xD1, ñ=0xF1)
            });
        }
        return sb.ToString();
    }

    /// <summary>
    /// RFC 4180 quote-aware CSV record parser that preserves commas, doubled quotes (""),
    /// and embedded newlines inside quoted fields, normalizing each value to Unicode NFC.
    /// </summary>
    public static List<string[]> ParseCsvRecords(string content)
    {
        var records = new List<string[]>();
        if (string.IsNullOrEmpty(content))
        {
            return records;
        }

        if (content[0] == '\uFEFF')
        {
            content = content[1..];
        }

        var currentRow = new List<string>();
        var currentField = new StringBuilder();
        bool inQuotes = false;

        void CommitField()
        {
            var normalized = TextNormalizationHelper.NormalizeUnicodeInput(currentField.ToString()) ?? string.Empty;
            currentRow.Add(normalized.Trim());
            currentField.Clear();
        }

        void CommitRow()
        {
            if (currentRow.Any(c => !string.IsNullOrWhiteSpace(c)))
            {
                records.Add(currentRow.ToArray());
            }
            currentRow.Clear();
        }

        for (int i = 0; i < content.Length; i++)
        {
            char ch = content[i];
            if (inQuotes)
            {
                if (ch == '"')
                {
                    if (i + 1 < content.Length && content[i + 1] == '"')
                    {
                        currentField.Append('"');
                        i++;
                    }
                    else
                    {
                        inQuotes = false;
                    }
                }
                else
                {
                    currentField.Append(ch);
                }
            }
            else
            {
                if (ch == '"' && currentField.Length == 0)
                {
                    inQuotes = true;
                }
                else if (ch == ',')
                {
                    CommitField();
                }
                else if (ch == '\r' || ch == '\n')
                {
                    if (ch == '\r' && i + 1 < content.Length && content[i + 1] == '\n')
                    {
                        i++;
                    }
                    CommitField();
                    CommitRow();
                }
                else
                {
                    currentField.Append(ch);
                }
            }
        }

        if (currentField.Length > 0 || currentRow.Count > 0)
        {
            CommitField();
            CommitRow();
        }

        return records;
    }

    private static string GetValue(Dictionary<string, string> dict, params string[] possibleKeys)
    {
        foreach (var key in possibleKeys)
        {
            if (string.IsNullOrWhiteSpace(key)) continue;
            var match = dict.FirstOrDefault(k => string.Equals(k.Key, key, StringComparison.OrdinalIgnoreCase));
            if (!string.IsNullOrEmpty(match.Key))
            {
                return match.Value;
            }
        }
        return string.Empty;
    }

    private static bool IsNonImportableField(string label)
    {
        if (string.IsNullOrWhiteSpace(label)) return true;
        var l = label.ToLowerInvariant();
        return l.Contains("special assistance") ||
               l.Contains("special needs") ||
               l.Contains("admission slip") ||
               l.Contains("admission number") ||
               l.Contains("receipt") ||
               l.Contains("amount paid") ||
               l.Contains("payment date");
    }

    private static string MapHeaderAlias(string label)
    {
        if (string.Equals(label, "Exam Category", StringComparison.OrdinalIgnoreCase)) return "Application Type";
        if (string.Equals(label, "Selected Exam Elements", StringComparison.OrdinalIgnoreCase)) return "Class/Element";
        if (label.Contains("Birth", StringComparison.OrdinalIgnoreCase)) return "Date of Birth";
        if (label.Contains("Course", StringComparison.OrdinalIgnoreCase) || label.Contains("Degree", StringComparison.OrdinalIgnoreCase)) return "Course / Degree";
        if (label.Contains("Graduated", StringComparison.OrdinalIgnoreCase)) return "Year Graduated";
        if (label.Contains("Special Order", StringComparison.OrdinalIgnoreCase) || label.Contains("SO Number", StringComparison.OrdinalIgnoreCase)) return "Special Order (SO) Number";
        if (label.Contains("School", StringComparison.OrdinalIgnoreCase)) return "School Name";
        if (label.Contains("Education", StringComparison.OrdinalIgnoreCase)) return "School Name";
        if (label.Contains("Zip", StringComparison.OrdinalIgnoreCase)) return "Zip Code";
        if (label.Contains("Email", StringComparison.OrdinalIgnoreCase)) return "Email";
        return label;
    }
}
