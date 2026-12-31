using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using FluentValidation;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;
using EDGE.Application.Forms.Dtos;

namespace EDGE.Application.Fees.ComputationRules;

public record GetVariantComputationRulesQuery(
    Guid ServiceVariantId,
    int? PageNumber = null,
    int? PageSize = null
) : IRequest<ApiResponse<VariantComputationRulesResponseDto>>;

public class GetVariantComputationRulesQueryValidator : AbstractValidator<GetVariantComputationRulesQuery>
{
    public GetVariantComputationRulesQueryValidator()
    {
        RuleFor(x => x.ServiceVariantId).NotEmpty();
        RuleFor(x => x.PageNumber)
            .GreaterThanOrEqualTo(1)
            .When(x => x.PageNumber.HasValue)
            .WithMessage("PageNumber must be at least 1.");
        RuleFor(x => x.PageSize)
            .InclusiveBetween(1, 100)
            .When(x => x.PageSize.HasValue)
            .WithMessage("PageSize must be between 1 and 100.");
    }
}

public class GetVariantComputationRulesQueryHandler
    : IRequestHandler<GetVariantComputationRulesQuery, ApiResponse<VariantComputationRulesResponseDto>>
{
    private readonly IServiceVariantComputationRuleRepository _ruleRepo;
    private readonly IServiceVariantRepository _variantRepo;
    private readonly IFormRepository _formRepo;
    private readonly IComputationRuleFormSyncService? _syncService;

    public GetVariantComputationRulesQueryHandler(
        IServiceVariantComputationRuleRepository ruleRepo,
        IServiceVariantRepository variantRepo,
        IFormRepository formRepo,
        IComputationRuleFormSyncService? syncService = null)
    {
        _ruleRepo = ruleRepo;
        _variantRepo = variantRepo;
        _formRepo = formRepo;
        _syncService = syncService;
    }

    public async Task<ApiResponse<VariantComputationRulesResponseDto>> Handle(
        GetVariantComputationRulesQuery request,
        CancellationToken cancellationToken)
    {
        var variant = await _variantRepo.GetByIdAsync(request.ServiceVariantId, cancellationToken);
        if (variant == null)
        {
            return ApiResponse<VariantComputationRulesResponseDto>.NotFound("Service variant not found.");
        }

        List<EDGE.Domain.Entities.ServiceVariantComputationRule> pagedRules;
        List<EDGE.Domain.Entities.ServiceVariantComputationRule> syncRules;
        int rulesTotalCount;
        int rulesPageNumber;
        int rulesPageSize;
        int rulesTotalPages;

        if (request.PageNumber.HasValue || request.PageSize.HasValue)
        {
            rulesPageNumber = request.PageNumber is > 0 ? request.PageNumber.Value : 1;
            rulesPageSize = request.PageSize is > 0 ? Math.Min(request.PageSize.Value, 100) : 10;
            var (items, totalCount) = await _ruleRepo.GetPagedByServiceVariantIdAsync(
                request.ServiceVariantId,
                rulesPageNumber,
                rulesPageSize,
                cancellationToken);
            pagedRules = items;
            rulesTotalCount = totalCount;
            rulesTotalPages = rulesPageSize > 0 ? (int)Math.Ceiling(totalCount / (double)rulesPageSize) : 0;
            syncRules = totalCount > pagedRules.Count
                ? await _ruleRepo.GetByServiceVariantIdAsync(request.ServiceVariantId, activeOnly: true, cancellationToken)
                : pagedRules;
        }
        else
        {
            var allRules = await _ruleRepo.GetByServiceVariantIdAsync(request.ServiceVariantId, activeOnly: false, cancellationToken);
            pagedRules = allRules;
            syncRules = allRules;
            rulesTotalCount = allRules.Count;
            rulesPageNumber = 1;
            rulesPageSize = Math.Max(10, allRules.Count);
            rulesTotalPages = allRules.Count > 0 ? 1 : 0;
        }

        var activeForm = variant.ServiceId != Guid.Empty
            ? await _formRepo.GetFormByServiceIdAsync(variant.ServiceId, variant.Id, null, cancellationToken)
            : null;

        var connectedFields = new List<ConnectedFormFieldSummaryDto>();
        FormDto? projectedFormSchema = null;

        if (activeForm != null)
        {
            var projectedSections = new List<FormSectionDto>();

            if (activeForm.Sections != null)
            {
                foreach (var sec in activeForm.Sections.Where(s => !s.IsDeleted).OrderBy(s => s.OrderIndex))
                {
                    var sectionVis = FormSectionDto.ExtractSectionVisibilityCondition(sec);
                    if (!FormFieldDto.IsConditionApplicableToVariant(sectionVis, variant))
                    {
                        continue;
                    }

                    var sectionTitle = FormSectionDto.ResolveTitle(sec, variant);
                    var projectedSectionFields = new List<FormFieldDto>();

                    if (sec.SectionFields != null)
                    {
                        foreach (var sf in sec.SectionFields.OrderBy(x => x.OrderIndex))
                        {
                            if (sf.Field == null) continue;
                            if (!FormFieldDto.IsConditionApplicableToVariant(sf.VisibilityCondition, variant))
                            {
                                continue;
                            }

                            var fieldDto = FormFieldDto.FromSectionField(sf, variant, activeForm.Id);
                            projectedSectionFields.Add(fieldDto);

                            if (string.Equals(fieldDto.Type, "divider", StringComparison.OrdinalIgnoreCase)) continue;

                            var optionItems = (fieldDto.Options ?? new List<FormFieldOptionDto>())
                                .Where(o => !string.IsNullOrWhiteSpace(o.Value) || !string.IsNullOrWhiteSpace(o.Label))
                                .Select(o => new ConnectedFieldOptionDto(
                                    Id: o.Id,
                                    Label: !string.IsNullOrWhiteSpace(o.Label) ? o.Label.Trim() : o.Value.Trim(),
                                    Value: !string.IsNullOrWhiteSpace(o.Value) ? o.Value.Trim() : o.Label.Trim()
                                ))
                                .ToList();

                            var opts = optionItems
                                .Select(o => !string.IsNullOrWhiteSpace(o.Value) ? o.Value : o.Label)
                                .Distinct(StringComparer.OrdinalIgnoreCase)
                                .ToList();

                            var repeaterCols = EDGE.Application.Common.Helpers.TabularFieldPayloadHelper.IsTabularFieldType(fieldDto.Type)
                                ? ComputationRuleFormSyncService.ExtractRepeaterColumns(fieldDto.ValidationRules)
                                : new List<ConnectedRepeaterColumnDto>();

                            connectedFields.Add(new ConnectedFormFieldSummaryDto(
                                FieldId: fieldDto.FieldId,
                                Label: fieldDto.Label,
                                FieldType: fieldDto.Type,
                                SectionTitle: sectionTitle,
                                Options: opts,
                                OptionItems: optionItems,
                                RepeaterColumns: repeaterCols,
                                FieldKey: !string.IsNullOrWhiteSpace(fieldDto.FieldKey) ? fieldDto.FieldKey : null
                            ));
                        }
                    }

                    projectedSections.Add(new FormSectionDto
                    {
                        Key = sec.Key,
                        Title = sectionTitle,
                        Required = false,
                        OrderIndex = sec.OrderIndex,
                        VisibilityCondition = sectionVis,
                        MetadataJson = FormSectionDto.ExtractEffectiveMetadataJson(sec),
                        Fields = projectedSectionFields
                    });
                }
            }

            projectedFormSchema = new FormDto
            {
                FormId = activeForm.Id,
                Key = activeForm.Key,
                ServiceId = activeForm.ServiceId,
                ServiceName = variant.Service?.Name ?? activeForm.Service?.Name,
                ServiceCode = variant.Service?.Code ?? activeForm.Service?.Code,
                ServiceVariantId = variant.Id,
                ServiceVariantName = variant.Description ?? variant.Type.ToString(),
                BaseFormId = activeForm.BaseFormId,
                Name = activeForm.Name,
                Version = activeForm.Version,
                IsActive = activeForm.IsActive,
                CategorySelectionRequired = activeForm.CategorySelectionRequired,
                IsCustomized = activeForm.ServiceVariantId.HasValue,
                CreatedAt = activeForm.CreatedAt,
                UpdatedAt = activeForm.LastModifiedAt,
                Sections = projectedSections
            };
        }

        var variantElements = (variant.ServiceVariantElements ?? Enumerable.Empty<EDGE.Domain.Entities.ServiceVariantElement>())
            .Where(e => !e.IsDeleted)
            .OrderBy(e => e.Code, StringComparer.OrdinalIgnoreCase)
            .Select(e => new VariantElementOptionDto(
                Id: e.Id,
                Code: e.Code,
                Name: !string.IsNullOrWhiteSpace(e.Description) ? e.Description : e.Code
            ))
            .ToList();

        var syncStatus = _syncService?.BuildSyncStatus(variant, activeForm, syncRules);

        var response = new VariantComputationRulesResponseDto(
            ServiceVariantId: variant.Id,
            ServiceId: variant.ServiceId,
            ServiceName: variant.Service?.Name,
            VariantName: variant.Description ?? variant.Type.ToString(),
            ApplicationType: variant.Type.ToString(),
            ConnectedFormId: activeForm?.Id,
            ConnectedFormName: activeForm?.Name,
            ConnectedFormVersion: activeForm?.Version,
            ConnectedFormFields: connectedFields,
            Rules: pagedRules.Select(ServiceVariantComputationRuleDto.FromEntity).ToList(),
            ConnectedFormSchema: projectedFormSchema,
            VariantElements: variantElements,
            SyncStatus: syncStatus,
            RulesTotalCount: rulesTotalCount,
            RulesPageNumber: rulesPageNumber,
            RulesPageSize: rulesPageSize,
            RulesTotalPages: rulesTotalPages
        );

        return ApiResponse<VariantComputationRulesResponseDto>.Success(response);
    }
}

public record GetFormFieldFeeRuleLinksQuery(Guid? ServiceId, Guid? FormId)
    : IRequest<ApiResponse<List<FormFieldFeeRuleLinkDto>>>;

public class GetFormFieldFeeRuleLinksQueryHandler
    : IRequestHandler<GetFormFieldFeeRuleLinksQuery, ApiResponse<List<FormFieldFeeRuleLinkDto>>>
{
    private readonly IServiceVariantComputationRuleRepository _ruleRepo;
    private readonly IFormRepository _formRepo;

    public GetFormFieldFeeRuleLinksQueryHandler(
        IServiceVariantComputationRuleRepository ruleRepo,
        IFormRepository formRepo)
    {
        _ruleRepo = ruleRepo;
        _formRepo = formRepo;
    }

    public async Task<ApiResponse<List<FormFieldFeeRuleLinkDto>>> Handle(
        GetFormFieldFeeRuleLinksQuery request,
        CancellationToken cancellationToken)
    {
        var allRules = new List<EDGE.Domain.Entities.ServiceVariantComputationRule>();

        if (request.ServiceId.HasValue && request.ServiceId.Value != Guid.Empty)
        {
            var groupServiceIds = _formRepo.GetCanonicalServiceGroupIds(request.ServiceId.Value);
            foreach (var svcId in groupServiceIds)
            {
                var svcRules = await _ruleRepo.GetByFormFieldReferenceAsync(svcId, request.FormId, cancellationToken);
                allRules.AddRange(svcRules);
            }
        }
        else if (request.FormId.HasValue && request.FormId.Value != Guid.Empty)
        {
            var formRules = await _ruleRepo.GetByFormFieldReferenceAsync(null, request.FormId, cancellationToken);
            allRules.AddRange(formRules);
        }

        var distinctRules = allRules
            .GroupBy(r => r.Id)
            .Select(g => g.First())
            .ToList();

        var links = new List<FormFieldFeeRuleLinkDto>();
        foreach (var rule in distinctRules)
        {
            if (string.IsNullOrWhiteSpace(rule.ConditionsJson)) continue;
            try
            {
                using var doc = JsonDocument.Parse(rule.ConditionsJson);
                if (doc.RootElement.ValueKind != JsonValueKind.Object) continue;
                if (!doc.RootElement.TryGetProperty("predicates", out var preds) || preds.ValueKind != JsonValueKind.Array) continue;

                foreach (var pred in preds.EnumerateArray())
                {
                    if (pred.ValueKind != JsonValueKind.Object) continue;
                    var source = pred.TryGetProperty("source", out var sEl) && sEl.ValueKind == JsonValueKind.String
                        ? sEl.GetString()?.Trim().ToLowerInvariant()
                        : "signal";
                    var fieldId = pred.TryGetProperty("fieldId", out var fEl) && fEl.ValueKind == JsonValueKind.String
                        ? fEl.GetString()?.Trim()
                        : null;
                    var columnKey = pred.TryGetProperty("columnKey", out var cEl) && cEl.ValueKind == JsonValueKind.String
                        ? cEl.GetString()?.Trim()
                        : null;
                    var key = pred.TryGetProperty("key", out var kEl) && kEl.ValueKind == JsonValueKind.String
                        ? kEl.GetString()?.Trim()
                        : null;
                    var predFieldKey = pred.TryGetProperty("fieldKey", out var fkEl) && fkEl.ValueKind == JsonValueKind.String
                        ? fkEl.GetString()?.Trim()
                        : null;

                    var refVals = new List<string>();
                    if (pred.TryGetProperty("value", out var vEl))
                    {
                        if (vEl.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(vEl.GetString()))
                            refVals.Add(vEl.GetString()!.Trim());
                        else if (vEl.ValueKind == JsonValueKind.Array)
                        {
                            foreach (var item in vEl.EnumerateArray())
                            {
                                var s = item.ValueKind == JsonValueKind.String ? item.GetString()?.Trim() : item.ToString().Trim();
                                if (!string.IsNullOrWhiteSpace(s)) refVals.Add(s);
                            }
                        }
                    }
                    if (pred.TryGetProperty("values", out var vsEl) && vsEl.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var item in vsEl.EnumerateArray())
                        {
                            var s = item.ValueKind == JsonValueKind.String ? item.GetString()?.Trim() : item.ToString().Trim();
                            if (!string.IsNullOrWhiteSpace(s)) refVals.Add(s);
                        }
                    }

                    if (!string.IsNullOrWhiteSpace(fieldId) || !string.IsNullOrWhiteSpace(predFieldKey) || !string.IsNullOrWhiteSpace(key))
                    {
                        links.Add(new FormFieldFeeRuleLinkDto(
                            FieldId: source == "field" ? fieldId : null,
                            SignalKey: source == "signal" ? key : null,
                            RuleId: rule.Id,
                            RuleName: rule.RuleName,
                            ServiceVariantId: rule.ServiceVariantId,
                            VariantName: rule.ServiceVariant?.Description ?? rule.ServiceVariant?.Type.ToString(),
                            ReferencedValues: refVals.Distinct(StringComparer.OrdinalIgnoreCase).ToList(),
                            ColumnKey: source == "field" ? columnKey : null,
                            FieldKey: source == "field" ? predFieldKey : null
                        ));
                    }
                }
            }
            catch
            {
                // Skip malformed JSON
            }
        }

        return ApiResponse<List<FormFieldFeeRuleLinkDto>>.Success(links);
    }
}

public record ComputationRuleVariantGroupDto(
    Guid ServiceVariantId,
    Guid? ServiceId,
    string? ServiceName,
    string? ServiceCode,
    string VariantName,
    string ApplicationType,
    int ActiveRuleCount,
    string? PrimaryFormula,
    bool HasLateRenewalSurcharge,
    bool HasSpectrumUserFee
);

public record GetComputationRuleVariantGroupsQuery(
    Guid? ServiceId = null,
    string? ApplicationType = null,
    int? PageNumber = null,
    int? PageSize = null,
    string? SearchTerm = null
) : IRequest<PaginatedApiResponse<ComputationRuleVariantGroupDto>>;

public class GetComputationRuleVariantGroupsQueryValidator : AbstractValidator<GetComputationRuleVariantGroupsQuery>
{
    public GetComputationRuleVariantGroupsQueryValidator()
    {
        RuleFor(x => x.PageNumber)
            .GreaterThanOrEqualTo(1)
            .When(x => x.PageNumber.HasValue)
            .WithMessage("PageNumber must be at least 1.");

        RuleFor(x => x.PageSize)
            .InclusiveBetween(1, 100)
            .When(x => x.PageSize.HasValue)
            .WithMessage("PageSize must be between 1 and 100.");
    }
}

public class GetComputationRuleVariantGroupsQueryHandler
    : IRequestHandler<GetComputationRuleVariantGroupsQuery, PaginatedApiResponse<ComputationRuleVariantGroupDto>>
{
    private readonly IServiceVariantComputationRuleRepository _ruleRepo;

    public GetComputationRuleVariantGroupsQueryHandler(IServiceVariantComputationRuleRepository ruleRepo)
    {
        _ruleRepo = ruleRepo;
    }

    public async Task<PaginatedApiResponse<ComputationRuleVariantGroupDto>> Handle(
        GetComputationRuleVariantGroupsQuery request,
        CancellationToken cancellationToken)
    {
        int pageNumber = request.PageNumber is > 0 ? request.PageNumber.Value : 1;
        int pageSize = request.PageSize is > 0 ? Math.Min(request.PageSize.Value, 100) : 10;

        var (rules, totalGroupCount) = await _ruleRepo.GetPagedActiveByVariantAsync(
            serviceId: request.ServiceId,
            applicationType: request.ApplicationType,
            searchTerm: request.SearchTerm,
            pageNumber: pageNumber,
            pageSize: pageSize,
            cancellationToken: cancellationToken);

        var groups = rules
            .GroupBy(r => r.ServiceVariantId)
            .Select(g =>
            {
                var first = g.OrderBy(x => x.Priority).ThenBy(x => x.RuleName, StringComparer.OrdinalIgnoreCase).First();
                var sv = first.ServiceVariant;
                return new ComputationRuleVariantGroupDto(
                    ServiceVariantId: g.Key,
                    ServiceId: sv?.ServiceId,
                    ServiceName: sv?.Service?.Name,
                    ServiceCode: sv?.Service?.Code,
                    VariantName: sv?.Description ?? sv?.Type.ToString() ?? "Variant",
                    ApplicationType: sv?.Type.ToString() ?? "Standard",
                    ActiveRuleCount: g.Count(),
                    PrimaryFormula: first.FormulaExpression,
                    HasLateRenewalSurcharge: g.Any(x => x.ApplyLateRenewalSurcharge),
                    HasSpectrumUserFee: g.Any(x => x.ApplySpectrumUserFee)
                );
            })
            .OrderBy(x => x.ServiceName)
            .ThenBy(x => x.VariantName)
            .ThenBy(x => x.ApplicationType)
            .ThenBy(x => x.ServiceVariantId)
            .ToList();

        return new PaginatedApiResponse<ComputationRuleVariantGroupDto>(groups, pageNumber, pageSize, totalGroupCount);
    }
}
