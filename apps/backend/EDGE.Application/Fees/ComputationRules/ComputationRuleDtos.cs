using System;
using System.Collections.Generic;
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

public record ConnectedFormFieldSummaryDto(
    Guid FieldId,
    string Label,
    string FieldType,
    string SectionTitle,
    List<string> Options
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
    List<ServiceVariantComputationRuleDto> Rules
);

public record FormFieldFeeRuleLinkDto(
    string? FieldId,
    string? SignalKey,
    Guid RuleId,
    string RuleName,
    Guid ServiceVariantId,
    string? VariantName,
    List<string> ReferencedValues
);
