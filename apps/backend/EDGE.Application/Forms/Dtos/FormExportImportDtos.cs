using System;
using System.Collections.Generic;

namespace EDGE.Application.Forms.Dtos;

public sealed class FormExportPackageDto
{
    public string SchemaVersion { get; set; } = "1.0";
    public DateTime ExportedAtUtc { get; set; } = DateTime.UtcNow;
    public string Scope { get; set; } = "form";
    public bool IncludeCustomizedVariants { get; set; } = true;
    public List<ExportedFormItemDto> Forms { get; set; } = new();
}

public sealed class ExportedFormItemDto
{
    public string FormKey { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Version { get; set; } = "1.0";
    public bool CategorySelectionRequired { get; set; }
    public bool IsVariantForm { get; set; }
    public ExportedServiceRefDto Service { get; set; } = new();
    public ExportedVariantRefDto? Variant { get; set; }
    public List<ExportedSectionDto> Sections { get; set; } = new();
}

public sealed class ExportedServiceRefDto
{
    public Guid? ServiceIdHint { get; set; }
    public string? Code { get; set; }
    public string Name { get; set; } = string.Empty;
}

public sealed class ExportedVariantRefDto
{
    public Guid? ServiceVariantIdHint { get; set; }
    public string Type { get; set; } = string.Empty;
    public string? Description { get; set; }
    public bool IsIndividual { get; set; } = true;
}

public sealed class ExportedSectionDto
{
    public string Key { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public bool Required { get; set; } = true;
    public int OrderIndex { get; set; }
    public string? VisibilityCondition { get; set; }
    public string? MetadataJson { get; set; }
    public List<ExportedFieldDto> Fields { get; set; } = new();
}

public sealed class ExportedFieldDto
{
    public string FieldKey { get; set; } = string.Empty;
    public Guid? CanonicalFieldIdHint { get; set; }
    public string Label { get; set; } = string.Empty;
    public string Type { get; set; } = "text";
    public bool IsRequired { get; set; }
    public int OrderIndex { get; set; }
    public string? ValidationRules { get; set; }
    public string? VisibilityCondition { get; set; }
}

public sealed class FormImportOptionsDto
{
    /// <summary>
    /// "create_draft" (recommended for Production) or "update_active".
    /// </summary>
    public string PublishMode { get; set; } = "create_draft";
    public Guid? TargetServiceIdOverride { get; set; }
    public Guid? TargetVariantIdOverride { get; set; }
    public bool SkipUnmatched { get; set; } = true;
}

public sealed class FormImportPreviewResultDto
{
    public bool CanImport { get; set; }
    public string PublishMode { get; set; } = "create_draft";
    public int TotalFormsInPackage { get; set; }
    public int ImportableFormsCount { get; set; }
    public int UnmatchedFormsCount { get; set; }
    public List<string> GlobalErrors { get; set; } = new();
    public List<FormImportPreviewItemDto> Items { get; set; } = new();
}

public sealed class FormImportPreviewItemDto
{
    public int Index { get; set; }
    public string FormKey { get; set; } = string.Empty;
    public string FormName { get; set; } = string.Empty;
    public string SourceVersion { get; set; } = "1.0";
    public bool IsVariantForm { get; set; }
    public string SourceServiceLabel { get; set; } = string.Empty;
    public string? SourceVariantLabel { get; set; }

    public bool IsMatched { get; set; }
    public Guid? MatchedServiceId { get; set; }
    public string? MatchedServiceName { get; set; }
    public string? MatchedServiceCode { get; set; }
    public Guid? MatchedVariantId { get; set; }
    public string? MatchedVariantLabel { get; set; }

    public string PlannedAction { get; set; } = "create_draft";
    public string PlannedVersion { get; set; } = "1.0";
    public int SectionsCount { get; set; }
    public int FieldsCount { get; set; }
    public int FieldsReusedCount { get; set; }
    public int FieldsCreatedCount { get; set; }
    public List<string> Warnings { get; set; } = new();
    public List<string> Errors { get; set; } = new();
}

public sealed class FormImportCommitResultDto
{
    public int ImportedCount { get; set; }
    public int SkippedCount { get; set; }
    public int TotalFieldsReused { get; set; }
    public int TotalFieldsCreated { get; set; }
    public List<FormImportItemResultDto> Items { get; set; } = new();
}

public sealed class FormImportItemResultDto
{
    public string FormKey { get; set; } = string.Empty;
    public string FormName { get; set; } = string.Empty;
    public bool IsVariantForm { get; set; }
    public bool Imported { get; set; }
    public Guid? FormId { get; set; }
    public string Version { get; set; } = "1.0";
    public bool IsActive { get; set; }
    public string? TargetServiceName { get; set; }
    public string? TargetVariantLabel { get; set; }
    public int FieldsReusedCount { get; set; }
    public int FieldsCreatedCount { get; set; }
    public string? SkipReason { get; set; }
}
