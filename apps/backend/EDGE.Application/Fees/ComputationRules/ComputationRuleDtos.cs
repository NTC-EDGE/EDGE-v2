using System;
using System.Collections.Generic;
using EDGE.Application.Forms.Dtos;
using EDGE.Domain.Entities;

namespace EDGE.Application.Fees.ComputationRules;

public record ServiceVariantComputationRuleDto(
    Guid Id,
    Guid ServiceVariantId,
    Guid? FormId,
    string RuleName,
    string? Description,
    int Priority,
    string RuleMode,
    string ConditionsJson,
    string FormulaExpression,
    string FeeRatesJson,
    bool ApplyLateRenewalSurcharge,
    bool ApplySpectrumUserFee,
    bool IsActive,
    bool IsSystemSeeded,
    DateTime CreatedAt,
    DateTime? LastModifiedAt
)
{
    public static ServiceVariantComputationRuleDto FromEntity(ServiceVariantComputationRule e) => new(
        Id: e.Id,
        ServiceVariantId: e.ServiceVariantId,
        FormId: e.FormId,
        RuleName: e.RuleName,
        Description: e.Description,
        Priority: e.Priority,
        RuleMode: e.RuleMode,
        ConditionsJson: e.ConditionsJson,
        FormulaExpression: e.FormulaExpression,
        FeeRatesJson: e.FeeRatesJson,
        ApplyLateRenewalSurcharge: e.ApplyLateRenewalSurcharge,
        ApplySpectrumUserFee: e.ApplySpectrumUserFee,
        IsActive: e.IsActive,
        IsSystemSeeded: e.IsSystemSeeded,
        CreatedAt: e.CreatedAt,
        LastModifiedAt: e.LastModifiedAt
    );
}

public record ConnectedFieldOptionDto(
    string? Id,
    string Label,
    string Value
);

public record ConnectedRepeaterColumnDto(
    string Key,
    string Label,
    string Type,
    List<ConnectedFieldOptionDto> Options
);

public record ConnectedFormFieldSummaryDto(
    Guid FieldId,
    string Label,
    string FieldType,
    string SectionTitle,
    List<string> Options,
    List<ConnectedFieldOptionDto>? OptionItems = null,
    List<ConnectedRepeaterColumnDto>? RepeaterColumns = null,
    string? FieldKey = null
);

public record VariantElementOptionDto(
    Guid Id,
    string Code,
    string Name
);

public record FormRuleSyncIssueDto(
    string Severity,
    string Code,
    Guid? RuleId,
    string? RuleName,
    Guid? FieldId,
    string? FieldLabel,
    string? ColumnKey,
    string? ReferencedValue,
    string Message,
    string? FieldKey = null
);

public record FormRuleSyncStatusDto(
    string Status,
    Guid? ConnectedFormId,
    string? ConnectedFormName,
    string? ConnectedFormVersion,
    DateTime? FormUpdatedAt,
    int RelinkedRulesCount,
    int CascadedOptionRenamesCount,
    List<FormRuleSyncIssueDto> Issues
);

public record VariantComputationRulesResponseDto(
    Guid ServiceVariantId,
    Guid? ServiceId,
    string? ServiceName,
    string? VariantName,
    string? ApplicationType,
    Guid? ConnectedFormId,
    string? ConnectedFormName,
    string? ConnectedFormVersion,
    List<ConnectedFormFieldSummaryDto> ConnectedFormFields,
    List<ServiceVariantComputationRuleDto> Rules,
    FormDto? ConnectedFormSchema = null,
    List<VariantElementOptionDto>? VariantElements = null,
    FormRuleSyncStatusDto? SyncStatus = null,
    int RulesTotalCount = 0,
    int RulesPageNumber = 1,
    int RulesPageSize = 10,
    int RulesTotalPages = 0
);

public record FormFieldFeeRuleLinkDto(
    string? FieldId,
    string? SignalKey,
    Guid RuleId,
    string RuleName,
    Guid ServiceVariantId,
    string? VariantName,
    List<string> ReferencedValues,
    string? ColumnKey = null,
    string? FieldKey = null
);
