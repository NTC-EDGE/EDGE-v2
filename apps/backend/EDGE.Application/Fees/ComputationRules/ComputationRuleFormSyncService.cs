using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Forms.Dtos;
using EDGE.Domain.Entities;

namespace EDGE.Application.Fees.ComputationRules;

public sealed record FormFieldSnapshotEntry(
    Guid FieldId,
    string Label,
    string FieldType,
    List<ConnectedFieldOptionDto> Options,
    Dictionary<string, List<ConnectedFieldOptionDto>> RepeaterColumnOptions,
    string? FieldKey = null
);

public sealed record FormRuleSyncSnapshot(
    Dictionary<Guid, Dictionary<Guid, FormFieldSnapshotEntry>> VariantFieldMaps,
    Dictionary<Guid, Guid?> VariantActiveFormIds
);

public sealed record FormRuleSyncMutationSummary(
    int RelinkedRulesCount,
    int CascadedOptionRenamesCount
);

public interface IComputationRuleFormSyncService
{
    Task<FormRuleSyncSnapshot> CaptureSnapshotAsync(
        Guid serviceId,
        Guid? serviceVariantId = null,
        CancellationToken cancellationToken = default);

    Task<FormRuleSyncMutationSummary> SyncAfterFormChangeAsync(
        Guid serviceId,
        Guid? serviceVariantId = null,
        FormRuleSyncSnapshot? beforeSnapshot = null,
        bool isRevert = false,
        CancellationToken cancellationToken = default);

    Task<FormRuleSyncStatusDto?> SyncVariantRulesAsync(
        Guid serviceVariantId,
        CancellationToken cancellationToken = default);

    FormRuleSyncStatusDto BuildSyncStatus(
        ServiceVariant variant,
        Form? activeForm,
        IReadOnlyList<ServiceVariantComputationRule> rules,
        int relinkedCount = 0,
        int cascadedCount = 0);
}

public sealed class ComputationRuleFormSyncService : IComputationRuleFormSyncService
{
    private readonly IFormRepository _formRepo;
    private readonly IServiceVariantRepository _variantRepo;
    private readonly IServiceVariantComputationRuleRepository _ruleRepo;
    private readonly IUnitOfWork _unitOfWork;

    public ComputationRuleFormSyncService(
        IFormRepository formRepo,
        IServiceVariantRepository variantRepo,
        IServiceVariantComputationRuleRepository ruleRepo,
        IUnitOfWork unitOfWork)
    {
        _formRepo = formRepo;
        _variantRepo = variantRepo;
        _ruleRepo = ruleRepo;
        _unitOfWork = unitOfWork;
    }

    public async Task<FormRuleSyncSnapshot> CaptureSnapshotAsync(
        Guid serviceId,
        Guid? serviceVariantId = null,
        CancellationToken cancellationToken = default)
    {
        var variants = await ResolveAffectedVariantsAsync(serviceId, serviceVariantId, cancellationToken);
        var variantMaps = new Dictionary<Guid, Dictionary<Guid, FormFieldSnapshotEntry>>();
        var activeFormIds = new Dictionary<Guid, Guid?>();

        foreach (var variant in variants)
        {
            var activeForm = variant.ServiceId != Guid.Empty
                ? await _formRepo.GetFormByServiceIdAsync(variant.ServiceId, variant.Id, null, cancellationToken)
                : null;
            activeFormIds[variant.Id] = activeForm?.Id;
            variantMaps[variant.Id] = BuildFieldSnapshotMap(activeForm, variant);
        }

        return new FormRuleSyncSnapshot(variantMaps, activeFormIds);
    }

    public async Task<FormRuleSyncMutationSummary> SyncAfterFormChangeAsync(
        Guid serviceId,
        Guid? serviceVariantId = null,
        FormRuleSyncSnapshot? beforeSnapshot = null,
        bool isRevert = false,
        CancellationToken cancellationToken = default)
    {
        var variants = await ResolveAffectedVariantsAsync(serviceId, serviceVariantId, cancellationToken);
        var totalRelinked = 0;
        var totalCascaded = 0;
        var anyModified = false;

        foreach (var variant in variants)
        {
            var rules = await _ruleRepo.GetByServiceVariantIdAsync(variant.Id, activeOnly: false, cancellationToken);
            if (rules.Count == 0) continue;

            var activeForm = variant.ServiceId != Guid.Empty
                ? await _formRepo.GetFormByServiceIdAsync(variant.ServiceId, variant.Id, null, cancellationToken)
                : null;
            var afterMap = BuildFieldSnapshotMap(activeForm, variant);

            Dictionary<Guid, FormFieldSnapshotEntry>? beforeMap = null;
            if (beforeSnapshot != null)
            {
                beforeSnapshot.VariantFieldMaps.TryGetValue(variant.Id, out beforeMap);
            }

            Guid? previousActiveFormId = null;
            if (beforeSnapshot != null)
            {
                beforeSnapshot.VariantActiveFormIds.TryGetValue(variant.Id, out previousActiveFormId);
            }

            var renameMap = beforeMap != null
                ? ComputeOptionRenames(beforeMap, afterMap)
                : new Dictionary<string, Dictionary<string, string>>(StringComparer.OrdinalIgnoreCase);

            foreach (var rule in rules)
            {
                if (rule.IsDeleted) continue;
                var ruleChanged = false;

                // 1. Relink FormId on activation or reset on revert
                if (rule.FormId.HasValue)
                {
                    if (isRevert)
                    {
                        if (activeForm == null || rule.FormId.Value != activeForm.Id)
                        {
                            rule.FormId = null;
                            totalRelinked++;
                            ruleChanged = true;
                        }
                    }
                    else if (activeForm != null && rule.FormId.Value != activeForm.Id)
                    {
                        // Relink if pinned to the previous active form or any older version for this variant
                        if (!previousActiveFormId.HasValue || rule.FormId.Value == previousActiveFormId.Value || activeForm.IsActive)
                        {
                            rule.FormId = activeForm.Id;
                            totalRelinked++;
                            ruleChanged = true;
                        }
                    }
                }

                // 2. Cascade option renames into ConditionsJson
                if (renameMap.Count > 0 && !string.IsNullOrWhiteSpace(rule.ConditionsJson))
                {
                    var (updatedJson, renamesApplied) = ApplyOptionRenamesToConditions(rule.ConditionsJson, renameMap);
                    if (renamesApplied > 0 && updatedJson != null)
                    {
                        rule.ConditionsJson = updatedJson;
                        totalCascaded += renamesApplied;
                        ruleChanged = true;
                    }
                }

                if (ruleChanged)
                {
                    _ruleRepo.Update(rule);
                    anyModified = true;
                }
            }
        }

        if (anyModified)
        {
            await _unitOfWork.SaveChangesAsync(cancellationToken);
        }

        return new FormRuleSyncMutationSummary(totalRelinked, totalCascaded);
    }

    public async Task<FormRuleSyncStatusDto?> SyncVariantRulesAsync(
        Guid serviceVariantId,
        CancellationToken cancellationToken = default)
    {
        var variant = await _variantRepo.GetByIdAsync(serviceVariantId, cancellationToken);
        if (variant == null) return null;

        var rules = await _ruleRepo.GetByServiceVariantIdAsync(variant.Id, activeOnly: false, cancellationToken);
        var activeForm = variant.ServiceId != Guid.Empty
            ? await _formRepo.GetFormByServiceIdAsync(variant.ServiceId, variant.Id, null, cancellationToken)
            : null;

        var relinked = 0;
        var anyModified = false;
        if (activeForm != null)
        {
            foreach (var rule in rules)
            {
                if (rule.IsDeleted) continue;
                if (rule.FormId.HasValue && rule.FormId.Value != activeForm.Id)
                {
                    rule.FormId = activeForm.Id;
                    _ruleRepo.Update(rule);
                    relinked++;
                    anyModified = true;
                }
            }
        }

        if (anyModified)
        {
            await _unitOfWork.SaveChangesAsync(cancellationToken);
        }

        return BuildSyncStatus(variant, activeForm, rules, relinkedCount: relinked, cascadedCount: 0);
    }

    public FormRuleSyncStatusDto BuildSyncStatus(
        ServiceVariant variant,
        Form? activeForm,
        IReadOnlyList<ServiceVariantComputationRule> rules,
        int relinkedCount = 0,
        int cascadedCount = 0)
    {
        var issues = new List<FormRuleSyncIssueDto>();
        var fieldMap = BuildFieldSnapshotMap(activeForm, variant);
        var referencedValuesByTarget = new Dictionary<string, HashSet<string>>(StringComparer.OrdinalIgnoreCase);

        foreach (var rule in rules.Where(r => r != null && !r.IsDeleted && r.IsActive))
        {
            if (rule.FormId.HasValue && activeForm != null && rule.FormId.Value != activeForm.Id)
            {
                issues.Add(new FormRuleSyncIssueDto(
                    Severity: "Warning",
                    Code: "OutdatedFormVersion",
                    RuleId: rule.Id,
                    RuleName: rule.RuleName,
                    FieldId: null,
                    FieldLabel: null,
                    ColumnKey: null,
                    ReferencedValue: rule.FormId.Value.ToString(),
                    Message: $"Rule '{rule.RuleName}' is pinned to an older form version. Click Sync to link it to v{activeForm.Version}."
                ));
            }

            if (string.IsNullOrWhiteSpace(rule.ConditionsJson)) continue;

            try
            {
                using var doc = JsonDocument.Parse(rule.ConditionsJson);
                if (doc.RootElement.ValueKind != JsonValueKind.Object) continue;
                if (!doc.RootElement.TryGetProperty("predicates", out var preds) || preds.ValueKind != JsonValueKind.Array) continue;

                foreach (var pred in preds.EnumerateArray())
                {
                    if (pred.ValueKind != JsonValueKind.Object) continue;
                    var source = pred.TryGetProperty("source", out var srcEl) && srcEl.ValueKind == JsonValueKind.String
                        ? srcEl.GetString()?.Trim().ToLowerInvariant()
                        : "signal";
                    if (source != "field") continue;

                    var fieldKeyStr = pred.TryGetProperty("fieldKey", out var fkEl) && fkEl.ValueKind == JsonValueKind.String
                        ? fkEl.GetString()?.Trim()
                        : null;
                    var fieldIdStr = pred.TryGetProperty("fieldId", out var fidEl) && fidEl.ValueKind == JsonValueKind.String
                        ? fidEl.GetString()?.Trim()
                        : null;

                    Guid parsedFieldId = Guid.Empty;
                    FormFieldSnapshotEntry? matchedSnapByKey = null;
                    if (!string.IsNullOrWhiteSpace(fieldKeyStr))
                    {
                        matchedSnapByKey = fieldMap.Values.FirstOrDefault(s =>
                            !string.IsNullOrWhiteSpace(s.FieldKey) &&
                            string.Equals(s.FieldKey, fieldKeyStr, StringComparison.OrdinalIgnoreCase));
                        if (matchedSnapByKey != null)
                        {
                            parsedFieldId = matchedSnapByKey.FieldId;
                        }
                    }

                    if (parsedFieldId == Guid.Empty && !string.IsNullOrWhiteSpace(fieldIdStr))
                    {
                        Guid.TryParse(fieldIdStr, out parsedFieldId);
                    }

                    if (parsedFieldId == Guid.Empty && string.IsNullOrWhiteSpace(fieldKeyStr))
                    {
                        continue;
                    }

                    var columnKey = pred.TryGetProperty("columnKey", out var colEl) && colEl.ValueKind == JsonValueKind.String
                        ? colEl.GetString()?.Trim()
                        : null;
                    var op = pred.TryGetProperty("operator", out var opEl) && opEl.ValueKind == JsonValueKind.String
                        ? (opEl.GetString() ?? "equals").Trim().ToLowerInvariant()
                        : "equals";

                    var fieldSnap = matchedSnapByKey ?? (parsedFieldId != Guid.Empty && fieldMap.TryGetValue(parsedFieldId, out var byIdSnap) ? byIdSnap : null);
                    if (fieldSnap == null)
                    {
                        var fallbackLabel = pred.TryGetProperty("key", out var kEl) && kEl.ValueKind == JsonValueKind.String
                            ? kEl.GetString()
                            : (fieldKeyStr ?? fieldIdStr);
                        issues.Add(new FormRuleSyncIssueDto(
                            Severity: "Error",
                            Code: "MissingField",
                            RuleId: rule.Id,
                            RuleName: rule.RuleName,
                            FieldId: parsedFieldId != Guid.Empty ? parsedFieldId : null,
                            FieldLabel: fallbackLabel,
                            ColumnKey: columnKey,
                            ReferencedValue: null,
                            Message: $"Rule '{rule.RuleName}' references removed or hidden field '{fallbackLabel}'.",
                            FieldKey: fieldKeyStr
                        ));
                        continue;
                    }

                    List<ConnectedFieldOptionDto> targetOptions;
                    string targetDisplay;
                    string targetKey;

                    if (!string.IsNullOrWhiteSpace(columnKey))
                    {
                        if (!fieldSnap.RepeaterColumnOptions.TryGetValue(columnKey, out var colOpts))
                        {
                            issues.Add(new FormRuleSyncIssueDto(
                                Severity: "Error",
                                Code: "MissingField",
                                RuleId: rule.Id,
                                RuleName: rule.RuleName,
                                FieldId: parsedFieldId,
                                FieldLabel: fieldSnap.Label,
                                ColumnKey: columnKey,
                                ReferencedValue: null,
                                Message: $"Rule '{rule.RuleName}' references missing repeater column '{columnKey}' in '{fieldSnap.Label}'."
                            ));
                            continue;
                        }
                        targetOptions = colOpts;
                        targetDisplay = $"{fieldSnap.Label} → {columnKey}";
                        targetKey = BuildTargetKey(parsedFieldId, columnKey);
                    }
                    else
                    {
                        targetOptions = fieldSnap.Options;
                        targetDisplay = fieldSnap.Label;
                        targetKey = BuildTargetKey(parsedFieldId, null);
                    }

                    if (targetOptions.Count == 0) continue;
                    if (op is "is_empty" or "is_not_empty" or "gt" or "gte" or "lt" or "lte" or "between" or "contains" or "not_contains")
                    {
                        continue;
                    }

                    var refValues = ExtractPredicateValues(pred);
                    if (!referencedValuesByTarget.TryGetValue(targetKey, out var usedSet))
                    {
                        usedSet = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                        referencedValuesByTarget[targetKey] = usedSet;
                    }

                    foreach (var rv in refValues)
                    {
                        usedSet.Add(rv);
                        var exists = targetOptions.Any(o =>
                            string.Equals(o.Value, rv, StringComparison.OrdinalIgnoreCase) ||
                            string.Equals(o.Label, rv, StringComparison.OrdinalIgnoreCase));

                        if (!exists)
                        {
                            issues.Add(new FormRuleSyncIssueDto(
                                Severity: "Warning",
                                Code: "MissingOption",
                                RuleId: rule.Id,
                                RuleName: rule.RuleName,
                                FieldId: parsedFieldId,
                                FieldLabel: fieldSnap.Label,
                                ColumnKey: columnKey,
                                ReferencedValue: rv,
                                Message: $"Rule '{rule.RuleName}' matches option '{rv}', which is no longer in '{targetDisplay}'."
                            ));
                        }
                    }
                }
            }
            catch
            {
                // Ignore malformed JSON during sync inspection
            }
        }

        // Info alerts for newly added Form Builder options on fields already referenced by active rules
        foreach (var (targetKey, usedSet) in referencedValuesByTarget)
        {
            var (fieldId, colKey) = ParseTargetKey(targetKey);
            if (!fieldMap.TryGetValue(fieldId, out var snap)) continue;

            var opts = !string.IsNullOrWhiteSpace(colKey)
                ? (snap.RepeaterColumnOptions.TryGetValue(colKey, out var cOpts) ? cOpts : new List<ConnectedFieldOptionDto>())
                : snap.Options;

            var unmapped = opts
                .Where(o => !usedSet.Contains(o.Value) && !usedSet.Contains(o.Label))
                .Select(o => !string.IsNullOrWhiteSpace(o.Label) ? o.Label : o.Value)
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();

            if (unmapped.Count > 0)
            {
                var display = !string.IsNullOrWhiteSpace(colKey) ? $"{snap.Label} → {colKey}" : snap.Label;
                issues.Add(new FormRuleSyncIssueDto(
                    Severity: "Info",
                    Code: "UnmappedOption",
                    RuleId: null,
                    RuleName: null,
                    FieldId: fieldId,
                    FieldLabel: snap.Label,
                    ColumnKey: colKey,
                    ReferencedValue: string.Join(", ", unmapped),
                    Message: $"Form field '{display}' has option(s) not mapped to any rule: {string.Join(", ", unmapped)}."
                ));
            }
        }

        var status = issues.Any(i => i.Severity == "Error")
            ? "Error"
            : issues.Any(i => i.Severity == "Warning")
                ? "Warning"
                : (relinkedCount > 0 || cascadedCount > 0 ? "AutoSynced" : "InSync");

        return new FormRuleSyncStatusDto(
            Status: status,
            ConnectedFormId: activeForm?.Id,
            ConnectedFormName: activeForm?.Name,
            ConnectedFormVersion: activeForm?.Version,
            FormUpdatedAt: activeForm?.LastModifiedAt ?? activeForm?.CreatedAt,
            RelinkedRulesCount: relinkedCount,
            CascadedOptionRenamesCount: cascadedCount,
            Issues: issues
        );
    }

    public static List<ConnectedRepeaterColumnDto> ExtractRepeaterColumns(string? validationRules)
    {
        var cols = new List<ConnectedRepeaterColumnDto>();
        if (string.IsNullOrWhiteSpace(validationRules)) return cols;

        try
        {
            var trimmed = validationRules.Trim();
            if (!trimmed.StartsWith("{", StringComparison.Ordinal)) return cols;

            using var doc = JsonDocument.Parse(trimmed);
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return cols;
            if (!doc.RootElement.TryGetProperty("repeaterColumns", out var colsEl) || colsEl.ValueKind != JsonValueKind.Array)
            {
                return cols;
            }

            foreach (var col in colsEl.EnumerateArray())
            {
                if (col.ValueKind != JsonValueKind.Object) continue;
                var key = col.TryGetProperty("key", out var kEl) && kEl.ValueKind == JsonValueKind.String
                    ? kEl.GetString()?.Trim()
                    : null;
                if (string.IsNullOrWhiteSpace(key)) continue;

                var label = col.TryGetProperty("label", out var lEl) && lEl.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(lEl.GetString())
                    ? lEl.GetString()!.Trim()
                    : key;
                var type = col.TryGetProperty("type", out var tEl) && tEl.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(tEl.GetString())
                    ? tEl.GetString()!.Trim()
                    : "text";

                var colOpts = new List<ConnectedFieldOptionDto>();
                if (col.TryGetProperty("options", out var optEl) && optEl.ValueKind == JsonValueKind.Array)
                {
                    foreach (var opt in optEl.EnumerateArray())
                    {
                        var parsed = ParseOptionElement(opt);
                        if (parsed != null) colOpts.Add(parsed);
                    }
                }

                cols.Add(new ConnectedRepeaterColumnDto(key, label, type, colOpts));
            }
        }
        catch
        {
            // Ignore malformed validation rules
        }

        return cols;
    }

    public static Dictionary<Guid, FormFieldSnapshotEntry> BuildFieldSnapshotMap(Form? activeForm, ServiceVariant? variant)
    {
        var map = new Dictionary<Guid, FormFieldSnapshotEntry>();
        if (activeForm?.Sections == null) return map;

        foreach (var sec in activeForm.Sections.Where(s => !s.IsDeleted).OrderBy(s => s.OrderIndex))
        {
            var secVis = FormSectionDto.ExtractSectionVisibilityCondition(sec);
            if (!FormFieldDto.IsConditionApplicableToVariant(secVis, variant)) continue;
            if (sec.SectionFields == null) continue;

            foreach (var sf in sec.SectionFields.OrderBy(x => x.OrderIndex))
            {
                if (sf.Field == null) continue;
                if (string.Equals(sf.Field.FieldType, "divider", StringComparison.OrdinalIgnoreCase)) continue;
                if (!FormFieldDto.IsConditionApplicableToVariant(sf.VisibilityCondition, variant)) continue;

                var dto = FormFieldDto.FromSectionField(sf, variant, activeForm.Id);
                var opts = (dto.Options ?? new List<FormFieldOptionDto>())
                    .Where(o => !string.IsNullOrWhiteSpace(o.Value) || !string.IsNullOrWhiteSpace(o.Label))
                    .Select(o => new ConnectedFieldOptionDto(
                        Id: o.Id,
                        Label: !string.IsNullOrWhiteSpace(o.Label) ? o.Label.Trim() : o.Value.Trim(),
                        Value: !string.IsNullOrWhiteSpace(o.Value) ? o.Value.Trim() : o.Label.Trim()
                    ))
                    .ToList();

                var repeaterCols = ExtractRepeaterColumns(dto.ValidationRules);
                var colOptMap = new Dictionary<string, List<ConnectedFieldOptionDto>>(StringComparer.OrdinalIgnoreCase);
                foreach (var c in repeaterCols)
                {
                    colOptMap[c.Key] = c.Options;
                }

                map[dto.FieldId] = new FormFieldSnapshotEntry(
                    FieldId: dto.FieldId,
                    Label: dto.Label,
                    FieldType: dto.Type,
                    Options: opts,
                    RepeaterColumnOptions: colOptMap,
                    FieldKey: !string.IsNullOrWhiteSpace(dto.FieldKey) ? dto.FieldKey : null
                );
            }
        }

        return map;
    }

    public static Dictionary<string, Dictionary<string, string>> ComputeOptionRenames(
        Dictionary<Guid, FormFieldSnapshotEntry> before,
        Dictionary<Guid, FormFieldSnapshotEntry> after)
    {
        var renameMap = new Dictionary<string, Dictionary<string, string>>(StringComparer.OrdinalIgnoreCase);

        static void RegisterRenameTarget(
            Dictionary<string, Dictionary<string, string>> map,
            Guid fieldId,
            string? oldFieldKey,
            string? newFieldKey,
            string? colKey,
            Dictionary<string, string> renames)
        {
            map[BuildTargetKey(fieldId, colKey)] = renames;
            if (!string.IsNullOrWhiteSpace(oldFieldKey))
            {
                map[BuildFieldKeyTargetKey(oldFieldKey, colKey)] = renames;
            }
            if (!string.IsNullOrWhiteSpace(newFieldKey))
            {
                map[BuildFieldKeyTargetKey(newFieldKey, colKey)] = renames;
            }
        }

        foreach (var (fieldId, oldField) in before)
        {
            if (!after.TryGetValue(fieldId, out var newField)) continue;

            var scalarRenames = DiffOptionList(oldField.Options, newField.Options);
            if (scalarRenames.Count > 0)
            {
                RegisterRenameTarget(renameMap, fieldId, oldField.FieldKey, newField.FieldKey, null, scalarRenames);
            }

            foreach (var (colKey, oldColOpts) in oldField.RepeaterColumnOptions)
            {
                if (!newField.RepeaterColumnOptions.TryGetValue(colKey, out var newColOpts)) continue;
                var colRenames = DiffOptionList(oldColOpts, newColOpts);
                if (colRenames.Count > 0)
                {
                    RegisterRenameTarget(renameMap, fieldId, oldField.FieldKey, newField.FieldKey, colKey, colRenames);
                }
            }
        }

        return renameMap;
    }

    private static string BuildFieldKeyTargetKey(string fieldKey, string? colKey)
    {
        var normKey = fieldKey.Trim();
        return string.IsNullOrWhiteSpace(colKey)
            ? $"key::{normKey}"
            : $"key::{normKey}::{colKey.Trim()}";
    }

    internal static Dictionary<string, string> DiffOptionList(
        List<ConnectedFieldOptionDto> oldOpts,
        List<ConnectedFieldOptionDto> newOpts)
    {
        var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (oldOpts.Count == 0 || newOpts.Count == 0) return map;

        // 1. Match preserved option IDs first (exact rename tracking)
        var newById = new Dictionary<string, ConnectedFieldOptionDto>(StringComparer.OrdinalIgnoreCase);
        foreach (var opt in newOpts)
        {
            if (!string.IsNullOrWhiteSpace(opt.Id))
            {
                newById[opt.Id.Trim()] = opt;
            }
        }

        var matchedOldVals = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var matchedNewVals = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var oldOpt in oldOpts)
        {
            if (!string.IsNullOrWhiteSpace(oldOpt.Id) && newById.TryGetValue(oldOpt.Id.Trim(), out var updatedOpt))
            {
                matchedOldVals.Add(oldOpt.Value);
                matchedNewVals.Add(updatedOpt.Value);
                if (!string.Equals(oldOpt.Value, updatedOpt.Value, StringComparison.OrdinalIgnoreCase))
                {
                    map[oldOpt.Value] = updatedOpt.Value;
                }
                if (!string.Equals(oldOpt.Label, updatedOpt.Label, StringComparison.OrdinalIgnoreCase) &&
                    !string.Equals(oldOpt.Label, oldOpt.Value, StringComparison.OrdinalIgnoreCase))
                {
                    map[oldOpt.Label] = updatedOpt.Value;
                }
            }
        }

        // 2. Fallback: exact 1-to-1 value diff when options lack IDs
        var newValSet = new HashSet<string>(newOpts.Select(o => o.Value), StringComparer.OrdinalIgnoreCase);
        var oldValSet = new HashSet<string>(oldOpts.Select(o => o.Value), StringComparer.OrdinalIgnoreCase);

        var removed = oldOpts
            .Where(o => !matchedOldVals.Contains(o.Value) && !newValSet.Contains(o.Value))
            .ToList();
        var added = newOpts
            .Where(o => !matchedNewVals.Contains(o.Value) && !oldValSet.Contains(o.Value))
            .ToList();

        if (removed.Count == 1 && added.Count == 1)
        {
            map[removed[0].Value] = added[0].Value;
        }

        return map;
    }

    public static (string? UpdatedJson, int RenamesApplied) ApplyOptionRenamesToConditions(
        string conditionsJson,
        Dictionary<string, Dictionary<string, string>> renameMap)
    {
        try
        {
            var rootNode = JsonNode.Parse(conditionsJson) as JsonObject;
            if (rootNode == null) return (null, 0);
            if (rootNode["predicates"] is not JsonArray preds) return (null, 0);

            var totalApplied = 0;

            foreach (var item in preds)
            {
                if (item is not JsonObject pred) continue;
                var source = pred["source"]?.GetValue<string>()?.Trim().ToLowerInvariant() ?? "signal";
                if (source != "field") continue;

                var colKey = pred["columnKey"]?.GetValue<string>()?.Trim();
                Dictionary<string, string>? valueRenames = null;

                var fieldKeyStr = pred["fieldKey"]?.GetValue<string>()?.Trim();
                if (!string.IsNullOrWhiteSpace(fieldKeyStr))
                {
                    renameMap.TryGetValue(BuildFieldKeyTargetKey(fieldKeyStr, colKey), out valueRenames);
                }

                if (valueRenames == null || valueRenames.Count == 0)
                {
                    var fieldIdStr = pred["fieldId"]?.GetValue<string>()?.Trim();
                    if (!string.IsNullOrWhiteSpace(fieldIdStr) && Guid.TryParse(fieldIdStr, out var fieldId))
                    {
                        renameMap.TryGetValue(BuildTargetKey(fieldId, colKey), out valueRenames);
                    }
                }

                if (valueRenames == null || valueRenames.Count == 0)
                {
                    var keyAliasStr = pred["key"]?.GetValue<string>()?.Trim();
                    if (!string.IsNullOrWhiteSpace(keyAliasStr))
                    {
                        renameMap.TryGetValue(BuildFieldKeyTargetKey(keyAliasStr, colKey), out valueRenames);
                    }
                }

                if (valueRenames == null || valueRenames.Count == 0) continue;

                if (pred["value"] is JsonValue valScalar && valScalar.TryGetValue<string>(out var rawStr) && !string.IsNullOrWhiteSpace(rawStr))
                {
                    var trimmed = rawStr.Trim();
                    if (valueRenames.TryGetValue(trimmed, out var renamed))
                    {
                        pred["value"] = renamed;
                        totalApplied++;
                    }
                    else if (trimmed.Contains(','))
                    {
                        var parts = trimmed.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
                        var changed = false;
                        for (var i = 0; i < parts.Length; i++)
                        {
                            if (valueRenames.TryGetValue(parts[i], out var partRenamed))
                            {
                                parts[i] = partRenamed;
                                changed = true;
                                totalApplied++;
                            }
                        }
                        if (changed)
                        {
                            pred["value"] = string.Join(", ", parts);
                        }
                    }
                }
                else if (pred["value"] is JsonArray valArray)
                {
                    totalApplied += RewriteJsonArrayValues(valArray, valueRenames);
                }

                if (pred["values"] is JsonArray valuesArray)
                {
                    totalApplied += RewriteJsonArrayValues(valuesArray, valueRenames);
                }
            }

            return totalApplied > 0 ? (rootNode.ToJsonString(), totalApplied) : (null, 0);
        }
        catch
        {
            return (null, 0);
        }
    }

    private static int RewriteJsonArrayValues(JsonArray arr, Dictionary<string, string> valueRenames)
    {
        var count = 0;
        for (var i = 0; i < arr.Count; i++)
        {
            if (arr[i] is JsonValue jv && jv.TryGetValue<string>(out var s) && !string.IsNullOrWhiteSpace(s))
            {
                if (valueRenames.TryGetValue(s.Trim(), out var renamed))
                {
                    arr[i] = renamed;
                    count++;
                }
            }
        }
        return count;
    }

    private async Task<List<ServiceVariant>> ResolveAffectedVariantsAsync(
        Guid serviceId,
        Guid? serviceVariantId,
        CancellationToken cancellationToken)
    {
        if (serviceVariantId.HasValue && serviceVariantId.Value != Guid.Empty)
        {
            var single = await _variantRepo.GetByIdAsync(serviceVariantId.Value, cancellationToken);
            return single != null ? new List<ServiceVariant> { single } : new List<ServiceVariant>();
        }

        if (serviceId == Guid.Empty) return new List<ServiceVariant>();

        var groupServiceIds = _formRepo.GetCanonicalServiceGroupIds(serviceId);
        var result = new List<ServiceVariant>();
        var seen = new HashSet<Guid>();

        foreach (var svcId in groupServiceIds)
        {
            var variants = await _variantRepo.GetByServiceIdAsync(svcId, cancellationToken);
            if (variants == null) continue;
            foreach (var v in variants)
            {
                if (seen.Add(v.Id))
                {
                    result.Add(v);
                }
            }
        }

        return result;
    }

    private static ConnectedFieldOptionDto? ParseOptionElement(JsonElement el)
    {
        if (el.ValueKind == JsonValueKind.String)
        {
            var s = el.GetString()?.Trim();
            return !string.IsNullOrWhiteSpace(s) ? new ConnectedFieldOptionDto(null, s, s) : null;
        }
        if (el.ValueKind == JsonValueKind.Object)
        {
            var id = el.TryGetProperty("id", out var idEl) && idEl.ValueKind == JsonValueKind.String ? idEl.GetString()?.Trim() : null;
            var label = el.TryGetProperty("label", out var lEl) && lEl.ValueKind == JsonValueKind.String ? lEl.GetString()?.Trim() : null;
            var value = el.TryGetProperty("value", out var vEl) && vEl.ValueKind == JsonValueKind.String ? vEl.GetString()?.Trim() : null;
            var finalLabel = !string.IsNullOrWhiteSpace(label) ? label : value;
            var finalValue = !string.IsNullOrWhiteSpace(value) ? value : label;
            if (!string.IsNullOrWhiteSpace(finalLabel) && !string.IsNullOrWhiteSpace(finalValue))
            {
                return new ConnectedFieldOptionDto(id, finalLabel, finalValue);
            }
        }
        return null;
    }

    private static List<string> ExtractPredicateValues(JsonElement pred)
    {
        var list = new List<string>();
        if (pred.TryGetProperty("value", out var vEl))
        {
            if (vEl.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(vEl.GetString()))
            {
                var raw = vEl.GetString()!.Trim();
                if (raw.Contains(','))
                {
                    list.AddRange(raw.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));
                }
                else
                {
                    list.Add(raw);
                }
            }
            else if (vEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in vEl.EnumerateArray())
                {
                    var s = item.ValueKind == JsonValueKind.String ? item.GetString()?.Trim() : item.ToString().Trim();
                    if (!string.IsNullOrWhiteSpace(s)) list.Add(s);
                }
            }
        }
        if (pred.TryGetProperty("values", out var vsEl) && vsEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in vsEl.EnumerateArray())
            {
                var s = item.ValueKind == JsonValueKind.String ? item.GetString()?.Trim() : item.ToString().Trim();
                if (!string.IsNullOrWhiteSpace(s)) list.Add(s);
            }
        }
        return list.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
    }

    private static string BuildTargetKey(Guid fieldId, string? columnKey) =>
        string.IsNullOrWhiteSpace(columnKey)
            ? fieldId.ToString("D")
            : $"{fieldId:D}::{columnKey.Trim()}";

    private static (Guid FieldId, string? ColumnKey) ParseTargetKey(string key)
    {
        var idx = key.IndexOf("::", StringComparison.Ordinal);
        if (idx < 0)
        {
            return (Guid.Parse(key), null);
        }
        return (Guid.Parse(key[..idx]), key[(idx + 2)..]);
    }
}
