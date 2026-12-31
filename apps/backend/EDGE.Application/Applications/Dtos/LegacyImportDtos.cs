using System;
using System.Collections.Generic;

namespace EDGE.Application.Applications.Dtos;

public sealed class LegacyImportServiceVariantOptionDto
{
    public Guid Id { get; init; }
    public string Type { get; init; } = string.Empty;
    public string Description { get; init; } = string.Empty;
    public string DisplayName { get; init; } = string.Empty;
}

public sealed class LegacyImportScalarFieldSchemaDto
{
    public Guid FieldId { get; init; }
    public string Key { get; init; } = string.Empty;
    public string Label { get; init; } = string.Empty;
    public string SectionTitle { get; init; } = string.Empty;
    public string FieldType { get; init; } = "text";
    public bool IsRequired { get; init; }
    public List<string> AllowedOptions { get; init; } = new();
    public string SampleValue { get; init; } = string.Empty;
}

public sealed class LegacyImportTabularColumnSchemaDto
{
    public string Key { get; init; } = string.Empty;
    public string Label { get; init; } = string.Empty;
    public string ColumnType { get; init; } = "text";
    public bool IsRequired { get; init; }
    public List<string> AllowedOptions { get; init; } = new();
    public string SampleValue { get; init; } = string.Empty;
}

public sealed class LegacyImportTabularFieldSchemaDto
{
    public Guid FieldId { get; init; }
    public string Key { get; init; } = string.Empty;
    public string Label { get; init; } = string.Empty;
    public string SectionTitle { get; init; } = string.Empty;
    public string SheetName { get; init; } = string.Empty;
    public string StorageMode { get; init; } = "repeater"; // spreadsheet | repeater
    public bool IsRequired { get; init; }
    public List<LegacyImportTabularColumnSchemaDto> Columns { get; init; } = new();
}

public sealed class LegacyImportServiceSchemaDto
{
    public Guid ServiceId { get; init; }
    public string ServiceCode { get; init; } = string.Empty;
    public string ServiceName { get; init; } = string.Empty;
    public string ServiceCategory { get; init; } = string.Empty;
    public string CanonicalDocumentType { get; init; } = "Certificate";
    public Guid? FormId { get; init; }
    public string? FormName { get; init; }
    public string? FormVersion { get; init; }
    public Guid? SelectedVariantId { get; init; }
    public string? SelectedVariantName { get; init; }
    public List<LegacyImportServiceVariantOptionDto> Variants { get; init; } = new();
    public List<string> FieldOffices { get; init; } = new();
    public List<LegacyImportScalarFieldSchemaDto> ScalarFields { get; init; } = new();
    public List<LegacyImportTabularFieldSchemaDto> TabularFields { get; init; } = new();
}

public sealed class LegacyImportOrphanChildRowDto
{
    public string SheetName { get; set; } = string.Empty;
    public int RowNumber { get; set; }
    public string RecordKey { get; set; } = string.Empty;
    public string? Summary { get; set; }
}

public sealed class LegacyImportRowInputDto
{
    public int RowNumber { get; set; }
    public string? RecordKey { get; set; }
    public string Service { get; set; } = string.Empty;
    public string? TransactionType { get; set; }
    public string? DocumentType { get; set; }
    public string? FieldOffice { get; set; }
    public string ApplicantType { get; set; } = "Individual";
    public string? CompanyName { get; set; }
    public string? FirstName { get; set; }
    public string? MiddleName { get; set; }
    public string? LastName { get; set; }
    public string? Suffix { get; set; }
    public string? Region { get; set; }
    public string? Province { get; set; }
    public string? CityMunicipality { get; set; }
    public string? Barangay { get; set; }
    public string? StreetAddress { get; set; }
    public string? ZipCode { get; set; }
    public string? Address { get; set; }
    public string? ContactNumber { get; set; }
    public string? Email { get; set; }
    public string? FormNumber { get; set; }
    public string? LicenseNumber { get; set; }
    public string? CallSign { get; set; }
    public string? StationClass { get; set; }
    public string? FrequencyBand { get; set; }
    public string IssueDate { get; set; } = string.Empty;
    public string? ExpiryDate { get; set; }
    public string? OfficialReceiptNumber { get; set; }
    public decimal? AmountPaid { get; set; }
    public string? IssuedByStaffName { get; set; }
    public string? SourceSystem { get; set; }
    public string? Remarks { get; set; }

    /// <summary>
    /// Captured service-specific scalar Form Builder field values keyed by FieldId (GUID string).
    /// </summary>
    public Dictionary<string, string>? FormFieldValues { get; set; }

    /// <summary>
    /// Captured 1-to-many tabular/repeater child rows keyed by FieldId (GUID string),
    /// where each entry is a dictionary of columnKey -> cellValue.
    /// </summary>
    public Dictionary<string, List<Dictionary<string, string>>>? TabularFieldRows { get; set; }
}

public sealed class LegacyImportRowValidationDto
{
    public int RowNumber { get; init; }
    public string? RecordKey { get; init; }
    public string Status { get; init; } = "Valid"; // Valid | Duplicate | Error
    public Guid? ResolvedServiceId { get; init; }
    public string? ResolvedServiceName { get; init; }
    public Guid? ResolvedServiceVariantId { get; init; }
    public string? ResolvedTransactionType { get; init; }
    public string? ResolvedDocumentType { get; init; }
    public string? ResolvedFieldOffice { get; init; }
    public string? PrimaryNumber { get; init; }
    public string? GranteeName { get; init; }
    public DateTime? ParsedIssueDate { get; init; }
    public DateTime? ParsedExpiryDate { get; init; }
    public Guid? MatchedClientUserId { get; init; }
    public string? MatchedClientEmail { get; init; }
    public string? DuplicateExistingRecordSummary { get; init; }
    public int ScalarFieldsCapturedCount { get; init; }
    public int ChildEquipmentRowCount { get; init; }
    public List<string> TabularSummaries { get; init; } = new();
    public List<string> Errors { get; init; } = new();
    public List<string> Warnings { get; init; } = new();
}

public sealed class LegacyImportValidationResultDto
{
    public Guid? ServiceId { get; init; }
    public string? ServiceName { get; init; }
    public Guid? ServiceVariantId { get; init; }
    public string? ServiceVariantName { get; init; }
    public int TotalRows { get; init; }
    public int ValidCount { get; init; }
    public int DuplicateCount { get; init; }
    public int ErrorCount { get; init; }
    public int MatchedClientCount { get; init; }
    public int TotalChildRows { get; init; }
    public List<LegacyImportOrphanChildRowDto> OrphanChildRows { get; init; } = new();
    public List<LegacyImportRowValidationDto> Rows { get; init; } = new();
}

public sealed class LegacyImportFailedRowDto
{
    public int RowNumber { get; init; }
    public string? GranteeName { get; init; }
    public string? PrimaryNumber { get; init; }
    public string Reason { get; init; } = string.Empty;
}

public sealed class LegacyImportCommitResultDto
{
    public string BatchCode { get; init; } = string.Empty;
    public string SourceSystem { get; init; } = string.Empty;
    public int TotalProcessed { get; init; }
    public int ImportedCount { get; init; }
    public int SkippedDuplicateCount { get; init; }
    public int FailedCount { get; init; }
    public int LinkedClientCount { get; init; }
    public DateTime ImportedAtUtc { get; init; } = DateTime.UtcNow;
    public List<LegacyImportFailedRowDto> FailedRows { get; init; } = new();
}

public sealed class LegacyImportBatchSummaryDto
{
    public Guid Id { get; init; }
    public string BatchCode { get; init; } = string.Empty;
    public string SourceSystem { get; init; } = string.Empty;
    public string ImportedByName { get; init; } = string.Empty;
    public DateTime ImportedAtUtc { get; init; }
    public int ImportedCount { get; init; }
    public int SkippedDuplicateCount { get; init; }
    public int FailedCount { get; init; }
    public int LinkedClientCount { get; init; }
    public string? ServiceSummary { get; init; }
}

public sealed class LegacyImportBatchesPageDto
{
    public int TotalCount { get; init; }
    public int Page { get; init; }
    public int PageSize { get; init; }
    public int TotalPages { get; init; }
    public bool HasPreviousPage { get; init; }
    public bool HasNextPage { get; init; }
    public List<LegacyImportBatchSummaryDto> Items { get; init; } = new();
}
