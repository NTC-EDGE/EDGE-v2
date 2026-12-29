using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Common.Helpers;
using EDGE.Application.Forms.Dtos;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Applications.Helpers;

/// <summary>
/// Single source of truth for deriving a Service's Legacy Import Excel schema
/// (Scalar Form Builder columns + Multi-Sheet Tabular/Repeater columns) and
/// serializing imported child rows into native EDGE FormFieldValue payloads.
/// </summary>
public static class LegacyImportFormSchemaResolver
{
    // Standard applicant sync-back field IDs (mirroring formSpreadsheetHelper.ts)
    private static readonly Dictionary<Guid, string> StandardApplicantSyncFieldRoles = new()
    {
        [Guid.Parse("fd000000-0000-0000-0000-000000000001")] = "fullName",
        [Guid.Parse("fd000000-0000-0000-0000-000000000002")] = "birthDate",
        [Guid.Parse("fd000000-0000-0000-0000-000000000003")] = "address",
        [Guid.Parse("fd000000-0000-0000-0000-000000000004")] = "contactNo",
        [Guid.Parse("fd000000-0000-0000-0000-000000000005")] = "email",
        [Guid.Parse("fd000000-0000-0000-0000-000000000041")] = "sex",
        [Guid.Parse("fd000000-0000-0000-0000-000000000042")] = "civilStatus",
        [Guid.Parse("fd000000-0000-0000-0000-000000000043")] = "nationality",
        [Guid.Parse("fd000000-0000-0000-0000-000000000051")] = "region",
        [Guid.Parse("fd000000-0000-0000-0000-000000000052")] = "province",
        [Guid.Parse("fd000000-0000-0000-0000-000000000053")] = "city",
        [Guid.Parse("fd000000-0000-0000-0000-000000000054")] = "barangay",
        [Guid.Parse("fd000000-0000-0000-0000-000000000055")] = "street",
        [Guid.Parse("fd000000-0000-0000-0000-000000000056")] = "zipCode",
        [Guid.Parse("fd000000-0000-0000-0000-000000000081")] = "companyName",
        [Guid.Parse("fd000000-0000-0000-0000-000000000082")] = "representativeName",
        [Guid.Parse("fd000000-0000-0000-0000-000000000083")] = "representativePosition",
        [Guid.Parse("fd000000-0000-0000-0000-000000000086")] = "dtiSecRegistration",
        [Guid.Parse("fd000000-0000-0000-0000-000000000088")] = "applicantName",
        [Guid.Parse("fd000000-0000-0000-0000-000000000210")] = "middleName",
        [Guid.Parse("fd000000-0000-0000-0000-000000000211")] = "suffix",
    };

    private static readonly HashSet<Guid> ExcludedSystemFieldIds = new()
    {
        Guid.Parse("fd000000-0000-0000-0000-000000000012"), // Legal declaration checkbox
        Guid.Parse("fd000000-0000-0000-0000-000000000013"), // Applicant signature
        Guid.Parse("fd000000-0000-0000-0000-000000000226"), // BSD No. (assigned by NTC)
        Guid.Parse("fd000000-0000-0000-0000-000000000236"), // VAS Registration No. (assigned by NTC)
        Guid.Parse("fd000000-0000-0000-0000-000000000331"), // Attached proof file-only repeater
    };

    private static readonly HashSet<Guid> KnownRepeaterFieldIds = new()
    {
        Guid.Parse("fd000000-0000-0000-0000-000000000030"),
        Guid.Parse("fd000000-0000-0000-0000-000000000031"),
        Guid.Parse("fd000000-0000-0000-0000-000000000033"),
        Guid.Parse("fd000000-0000-0000-0000-000000000034"),
        Guid.Parse("fd000000-0000-0000-0000-000000000035"),
        Guid.Parse("fd000000-0000-0000-0000-000000000038"),
        Guid.Parse("fd000000-0000-0000-0000-000000000131"),
        Guid.Parse("fd000000-0000-0000-0000-000000000223"),
        Guid.Parse("fd000000-0000-0000-0000-000000000224"),
        Guid.Parse("fd000000-0000-0000-0000-000000000225"),
        Guid.Parse("fd000000-0000-0000-0000-000000000267"),
        Guid.Parse("fd000000-0000-0000-0000-000000000332"),
        Guid.Parse("fd000000-0000-0000-0000-000000000333"),
        Guid.Parse("fd000000-0000-0000-0000-000000000340"),
    };

    private static readonly HashSet<string> ExcludedFieldTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        "file",
        "upload",
        "attachment",
        "document",
        "signature",
        "header",
        "divider",
        "button",
        "label_only",
        "static_text",
        "system",
    };

    private static readonly HashSet<string> PersonalInfoSectionKeys = new(StringComparer.OrdinalIgnoreCase)
    {
        "applicant",
        "applicantperson",
        "applicantparticulars",
        "applicantaddress",
        "applicantcontact",
        "applicant_information",
        "applicantinfo",
        "personalinfo",
        "personal_information",
    };

    private static readonly HashSet<string> PersonalInfoSectionTitles = new(StringComparer.OrdinalIgnoreCase)
    {
        "applicant particulars",
        "applicant details",
        "applicant information",
    };

    private static readonly HashSet<string> NonInputSectionKeys = new(StringComparer.OrdinalIgnoreCase)
    {
        "declaration",
        "declarationandundertaking",
        "declaration_section",
        "payment",
        "paymentdetails",
        "fees",
        "accounting",
        "cashier",
        "bsd",
        "vasregistration",
    };

    private static readonly HashSet<string> NonInputSectionTitles = new(StringComparer.OrdinalIgnoreCase)
    {
        "declaration",
        "acknowledgement & applicant signature",
        "payment details",
    };

    public static LegacyImportServiceSchemaDto Resolve(
        Service service,
        Form? form,
        ServiceVariant? activeVariant,
        IReadOnlyList<string> fieldOffices)
    {
        var categoryName = service.ServiceCategory?.Name ?? service.Group ?? "General";
        var variantDisplay = activeVariant != null ? FormatVariantDisplayName(activeVariant) : null;
        var docProfile = IssuedDocumentTypeHelper.ResolveProfile(service.Code, service.Name, categoryName, variantDisplay);

        var variants = (service.ServiceVariants ?? Array.Empty<ServiceVariant>())
            .Where(v => !v.IsDeleted)
            .OrderBy(v => v.Type == ServiceVariantType.New ? 0 : 1)
            .ThenBy(v => v.Description ?? v.Type.ToString())
            .Select(v => new LegacyImportServiceVariantOptionDto
            {
                Id = v.Id,
                Type = v.Type.ToString(),
                Description = v.Description ?? string.Empty,
                DisplayName = FormatVariantDisplayName(v),
            })
            .ToList();

        var scalarFields = new List<LegacyImportScalarFieldSchemaDto>();
        var tabularFields = new List<LegacyImportTabularFieldSchemaDto>();

        if (form != null && form.Sections != null)
        {
            var usedScalarLabels = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var usedSheetNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
            {
                "Transactions",
                "DropdownLists",
                "Reference",
                "Instructions",
            };
            var seenFieldIds = new HashSet<Guid>();

            foreach (var section in form.Sections.Where(s => !s.IsDeleted).OrderBy(s => s.OrderIndex))
            {
                if (IsPersonalInfoSection(section) || IsNonInputSystemSection(section))
                {
                    continue;
                }

                var sectionVis = FormSectionDto.ExtractSectionVisibilityCondition(section);
                if (IsGloballyExcluded(sectionVis) || !FormFieldDto.IsConditionApplicableToVariant(sectionVis, activeVariant))
                {
                    continue;
                }

                var sectionTitle = FormSectionDto.ResolveTitle(section, activeVariant);
                if (string.IsNullOrWhiteSpace(sectionTitle))
                {
                    sectionTitle = section.Title ?? "Service Details";
                }

                var sectionHasRuntimeDeps = HasRuntimeFieldDependencies(sectionVis);
                var sectionHasVariantScope = HasVariantVisibilityScope(sectionVis);

                foreach (var sf in (section.SectionFields ?? Array.Empty<SectionField>()).OrderBy(x => x.OrderIndex))
                {
                    if (sf.Field == null || sf.Field.IsDeleted) continue;
                    if (!seenFieldIds.Add(sf.FieldId)) continue;

                    if (sf.Field.SyncBackOnSubmit || StandardApplicantSyncFieldRoles.ContainsKey(sf.FieldId))
                    {
                        continue;
                    }

                    if (IsGloballyExcluded(sf.VisibilityCondition) ||
                        !FormFieldDto.IsConditionApplicableToVariant(sf.VisibilityCondition, activeVariant))
                    {
                        continue;
                    }

                    var projected = FormFieldDto.FromSectionField(sf, activeVariant, form.Id);
                    if (string.IsNullOrWhiteSpace(projected.Label)) continue;

                    if (IsExcludedNonEditableField(projected.FieldId, projected.Type, projected.Label, projected.ValidationRules))
                    {
                        continue;
                    }

                    if (IsObsoleteCopyServiceField(service, categoryName, projected.FieldId, projected.Label))
                    {
                        continue;
                    }

                    var isConditionallyDependent = sectionHasRuntimeDeps || HasRuntimeFieldDependencies(sf.VisibilityCondition);
                    var isVariantScopedInServiceMode = activeVariant == null &&
                        (sectionHasVariantScope || HasVariantVisibilityScope(sf.VisibilityCondition));
                    var effectiveRequired = projected.IsRequired && !isConditionallyDependent && !isVariantScopedInServiceMode;

                    if (IsTabularField(projected.Type, projected.FieldId, projected.Label, projected.ValidationRules))
                    {
                        var columns = ExtractTabularColumns(projected.ValidationRules, projected.Label);
                        if (columns.Count == 0)
                        {
                            continue;
                        }

                        var sheetName = MakeUniqueExcelSheetName(projected.Label, usedSheetNames);
                        var storageMode = TabularFieldPayloadHelper.IsSpreadsheetFieldType(projected.Type)
                            ? "spreadsheet"
                            : "repeater";

                        tabularFields.Add(new LegacyImportTabularFieldSchemaDto
                        {
                            FieldId = projected.FieldId,
                            Key = ToSlugKey(projected.Label, $"table_{tabularFields.Count + 1}"),
                            Label = projected.Label.Trim(),
                            SectionTitle = sectionTitle.Trim(),
                            SheetName = sheetName,
                            StorageMode = storageMode,
                            IsRequired = effectiveRequired,
                            Columns = columns,
                        });
                        continue;
                    }

                    var allowedOptions = ExtractAllowedOptions(projected);
                    var cleanLabel = projected.Label.Trim();
                    if (!usedScalarLabels.Add(cleanLabel))
                    {
                        cleanLabel = $"{sectionTitle.Trim()} - {cleanLabel}";
                        usedScalarLabels.Add(cleanLabel);
                    }

                    scalarFields.Add(new LegacyImportScalarFieldSchemaDto
                    {
                        FieldId = projected.FieldId,
                        Key = ToSlugKey(cleanLabel, $"field_{scalarFields.Count + 1}"),
                        Label = cleanLabel,
                        SectionTitle = sectionTitle.Trim(),
                        FieldType = string.IsNullOrWhiteSpace(projected.Type) ? "text" : projected.Type.Trim().ToLowerInvariant(),
                        IsRequired = effectiveRequired,
                        AllowedOptions = allowedOptions,
                        SampleValue = BuildSampleValue(cleanLabel, projected.Type, allowedOptions),
                    });
                }
            }
        }

        return new LegacyImportServiceSchemaDto
        {
            ServiceId = service.Id,
            ServiceCode = service.Code ?? string.Empty,
            ServiceName = service.Name,
            ServiceCategory = categoryName,
            CanonicalDocumentType = docProfile.CanonicalDocumentType,
            FormId = form?.Id,
            FormName = form?.Name,
            FormVersion = form?.Version,
            SelectedVariantId = activeVariant?.Id,
            SelectedVariantName = variantDisplay,
            Variants = variants,
            FieldOffices = fieldOffices.ToList(),
            ScalarFields = scalarFields,
            TabularFields = tabularFields,
        };
    }

    public sealed record LegacyImportFieldRuleInfo(
        string? SectionVisibilityCondition,
        string? FieldVisibilityCondition,
        bool BaseIsRequired,
        bool HasRuntimeFieldDependencies);

    /// <summary>
    /// Extracts per-field visibility and requiredness metadata from the Service's Base Form
    /// so row-level validation can enforce variant-scoped required fields accurately when
    /// a single workbook mixes multiple Service Variants.
    /// </summary>
    public static Dictionary<Guid, LegacyImportFieldRuleInfo> ResolveFieldRuleMap(Form? form)
    {
        var map = new Dictionary<Guid, LegacyImportFieldRuleInfo>();
        if (form?.Sections == null) return map;

        foreach (var section in form.Sections.Where(s => !s.IsDeleted).OrderBy(s => s.OrderIndex))
        {
            if (IsPersonalInfoSection(section) || IsNonInputSystemSection(section))
            {
                continue;
            }

            var sectionVis = FormSectionDto.ExtractSectionVisibilityCondition(section);
            if (IsGloballyExcluded(sectionVis)) continue;

            var sectionHasRuntimeDeps = HasRuntimeFieldDependencies(sectionVis);

            foreach (var sf in (section.SectionFields ?? Array.Empty<SectionField>()).OrderBy(x => x.OrderIndex))
            {
                if (sf.Field == null || sf.Field.IsDeleted) continue;
                if (map.ContainsKey(sf.FieldId)) continue;
                if (IsGloballyExcluded(sf.VisibilityCondition)) continue;

                var hasRuntimeDeps = sectionHasRuntimeDeps || HasRuntimeFieldDependencies(sf.VisibilityCondition);
                map[sf.FieldId] = new LegacyImportFieldRuleInfo(
                    sectionVis,
                    sf.VisibilityCondition,
                    sf.IsRequired,
                    hasRuntimeDeps);
            }
        }

        return map;
    }

    public static bool IsFieldApplicableToVariant(LegacyImportFieldRuleInfo? rule, ServiceVariant? variant)
    {
        if (rule == null || variant == null) return true;
        return FormFieldDto.IsConditionApplicableToVariant(rule.SectionVisibilityCondition, variant)
            && FormFieldDto.IsConditionApplicableToVariant(rule.FieldVisibilityCondition, variant);
    }

    public static bool IsFieldRequiredForVariant(
        LegacyImportFieldRuleInfo? rule,
        ServiceVariant? variant,
        bool fallbackSchemaRequired)
    {
        if (rule == null) return fallbackSchemaRequired;
        if (rule.HasRuntimeFieldDependencies) return false;
        if (variant != null && !IsFieldApplicableToVariant(rule, variant)) return false;
        return variant != null ? rule.BaseIsRequired : fallbackSchemaRequired;
    }

    /// <summary>
    /// Returns the role -> FieldId map for standard applicant sync-back fields present on the Form
    /// so committed legacy imports also populate applicant sections in FormSubmission.
    /// </summary>
    public static Dictionary<string, Guid> ResolveApplicantSyncFieldMap(Form? form)
    {
        var map = new Dictionary<string, Guid>(StringComparer.OrdinalIgnoreCase);
        if (form?.Sections == null) return map;

        foreach (var section in form.Sections.Where(s => !s.IsDeleted))
        {
            foreach (var sf in section.SectionFields ?? Array.Empty<SectionField>())
            {
                if (sf.Field == null || sf.Field.IsDeleted) continue;
                if (StandardApplicantSyncFieldRoles.TryGetValue(sf.FieldId, out var role) && !map.ContainsKey(role))
                {
                    map[role] = sf.FieldId;
                }
            }
        }

        return map;
    }

    /// <summary>
    /// Serializes child equipment/frequency rows into the exact JSON payload format expected
    /// by EDGE Form Preview, PDF Printing, and TabularFieldPayloadHelper.
    /// </summary>
    public static string SerializeTabularFieldValue(
        LegacyImportTabularFieldSchemaDto tabularField,
        IReadOnlyList<Dictionary<string, string>> rows)
    {
        if (string.Equals(tabularField.StorageMode, "spreadsheet", StringComparison.OrdinalIgnoreCase))
        {
            var columns = tabularField.Columns.Select(c => new { key = c.Key, label = c.Label }).ToList();
            var matrix = new List<List<string>>(rows.Count);
            foreach (var row in rows)
            {
                var cells = new List<string>(tabularField.Columns.Count);
                foreach (var col in tabularField.Columns)
                {
                    cells.Add(ReadCellValue(row, col));
                }
                matrix.Add(cells);
            }

            return JsonSerializer.Serialize(new
            {
                __format = "spreadsheet",
                version = 1,
                columns,
                rows = matrix,
            });
        }

        // Standard repeater JSON array: [{ "colKey": "value", ... }]
        var list = new List<Dictionary<string, string>>(rows.Count);
        foreach (var row in rows)
        {
            var obj = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var col in tabularField.Columns)
            {
                obj[col.Key] = ReadCellValue(row, col);
            }
            // Also carry any extra custom keys the user provided
            foreach (var kvp in row)
            {
                if (!obj.ContainsKey(kvp.Key) && !string.IsNullOrWhiteSpace(kvp.Value))
                {
                    obj[kvp.Key] = kvp.Value.Trim();
                }
            }
            list.Add(obj);
        }

        return JsonSerializer.Serialize(list);
    }

    public static string ReadCellValue(Dictionary<string, string> row, LegacyImportTabularColumnSchemaDto col)
    {
        if (row.TryGetValue(col.Key, out var direct) && !string.IsNullOrWhiteSpace(direct))
        {
            return direct.Trim();
        }
        if (row.TryGetValue(col.Label, out var byLabel) && !string.IsNullOrWhiteSpace(byLabel))
        {
            return byLabel.Trim();
        }

        var targetKeyNorm = NormalizeToken(col.Key);
        var targetLabelNorm = NormalizeToken(col.Label);
        foreach (var kvp in row)
        {
            var kNorm = NormalizeToken(kvp.Key);
            if ((kNorm == targetKeyNorm || kNorm == targetLabelNorm) && !string.IsNullOrWhiteSpace(kvp.Value))
            {
                return kvp.Value.Trim();
            }
        }

        return string.Empty;
    }

    public static string FormatVariantDisplayName(ServiceVariant variant)
    {
        var desc = (variant.Description ?? string.Empty).Trim();
        var typeLabel = variant.Type switch
        {
            ServiceVariantType.NA => string.Empty,
            ServiceVariantType.FirstTaker => "First Taker",
            ServiceVariantType.CivicActionGroup => "Civic Action Group",
            _ => variant.Type.ToString(),
        };

        if (string.IsNullOrEmpty(desc))
        {
            return !string.IsNullOrEmpty(typeLabel) ? typeLabel : "Standard";
        }
        if (string.IsNullOrEmpty(typeLabel) ||
            desc.Equals(typeLabel, StringComparison.OrdinalIgnoreCase) ||
            desc.Equals(variant.Type.ToString(), StringComparison.OrdinalIgnoreCase) ||
            desc.EndsWith($"({typeLabel})", StringComparison.OrdinalIgnoreCase) ||
            desc.EndsWith($"({variant.Type})", StringComparison.OrdinalIgnoreCase))
        {
            return desc;
        }
        return $"{desc} ({typeLabel})";
    }

    private static bool IsPersonalInfoSection(FormSection sec)
    {
        var key = (sec.Key ?? string.Empty).Trim();
        var title = (sec.Title ?? string.Empty).Trim();
        return PersonalInfoSectionKeys.Contains(key) || PersonalInfoSectionTitles.Contains(title);
    }

    private static bool IsNonInputSystemSection(FormSection sec)
    {
        var meta = FormSectionDto.ExtractEffectiveMetadataJson(sec);
        if (HasRestrictedAccessPolicy(meta, "accessPolicy"))
        {
            return true;
        }

        var key = (sec.Key ?? string.Empty).Trim();
        var title = (sec.Title ?? string.Empty).Trim();
        return NonInputSectionKeys.Contains(key) || NonInputSectionTitles.Contains(title);
    }

    private static bool IsExcludedNonEditableField(Guid fieldId, string? fieldType, string label, string? validationRules)
    {
        if (ExcludedSystemFieldIds.Contains(fieldId)) return true;
        if (!string.IsNullOrWhiteSpace(fieldType) && ExcludedFieldTypes.Contains(fieldType.Trim())) return true;
        if (HasRestrictedAccessPolicy(validationRules, "accessPolicy")) return true;

        var l = label.Trim().ToLowerInvariant();
        if (l.Contains("hereby declare") ||
            l.Contains("applicant signature") ||
            l.Contains("attached proof") ||
            l.Contains("bsd no") ||
            l.Contains("assigned by ntc"))
        {
            return true;
        }

        return false;
    }

    private static bool IsObsoleteCopyServiceField(Service service, string categoryName, Guid fieldId, string label)
    {
        var sTitle = (service.Name ?? string.Empty).ToLowerInvariant();
        var sCat = categoryName.ToLowerInvariant();
        var sCode = (service.Code ?? string.Empty).ToLowerInvariant();

        var isCopyOfPermit = (sTitle.Contains("copy") && sTitle.Contains("permit")) ||
                             (sCat.Contains("permit") && sTitle.Contains("copy")) ||
                             sCode.Contains("copy_permit") ||
                             sCode.Contains("copy-permit");
        var isCopyOfCert = !isCopyOfPermit &&
                           ((sTitle.Contains("copy") && sTitle.Contains("certificate")) ||
                            sCode == "ntc_1_21" ||
                            (sCat.Contains("certificate") && sTitle.Contains("copy")));

        var fId = fieldId.ToString().ToLowerInvariant();
        var fLabel = label.Trim().ToLowerInvariant();

        if (isCopyOfPermit)
        {
            return fId is "fd000000-0000-0000-0000-000000000028"
                or "fd000000-0000-0000-0000-000000000123"
                or "fd000000-0000-0000-0000-000000000032"
                or "fd000000-0000-0000-0000-000000000240"
                or "fd000000-0000-0000-0000-000000000241"
                or "fd000000-0000-0000-0000-000000000242"
                || fLabel is "call sign" or "permit/rsl no." or "certificate number";
        }

        if (isCopyOfCert)
        {
            return fId is "fd000000-0000-0000-0000-000000000244"
                or "fd000000-0000-0000-0000-000000000245"
                or "fd000000-0000-0000-0000-000000000246"
                || fLabel is "detailsservice" or "permit no.";
        }

        return false;
    }

    private static bool IsTabularField(string? fieldType, Guid fieldId, string label, string? validationRules)
    {
        if (TabularFieldPayloadHelper.IsTabularFieldType(fieldType)) return true;
        if (KnownRepeaterFieldIds.Contains(fieldId)) return true;

        var cols = TabularFieldPayloadHelper.ExtractColumnDefinitionsFromValidationRules(validationRules);
        if (cols.Count > 0) return true;

        var l = label.Trim().ToLowerInvariant();
        return l.Contains("device particulars") || l.Contains("sim card / mobile numbers");
    }

    private static List<LegacyImportTabularColumnSchemaDto> ExtractTabularColumns(string? validationRulesJson, string fieldLabel)
    {
        var result = new List<LegacyImportTabularColumnSchemaDto>();
        if (!string.IsNullOrWhiteSpace(validationRulesJson) && validationRulesJson.TrimStart().StartsWith('{'))
        {
            try
            {
                using var doc = JsonDocument.Parse(validationRulesJson.Trim());
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                {
                    JsonElement colsEl;
                    var hasCols = (doc.RootElement.TryGetProperty("repeaterColumns", out colsEl) && colsEl.ValueKind == JsonValueKind.Array) ||
                                  (doc.RootElement.TryGetProperty("columns", out colsEl) && colsEl.ValueKind == JsonValueKind.Array);

                    if (hasCols)
                    {
                        int idx = 0;
                        foreach (var item in colsEl.EnumerateArray())
                        {
                            idx++;
                            if (item.ValueKind != JsonValueKind.Object) continue;

                            var rawType = ReadStringProp(item, "type")?.ToLowerInvariant() ?? "text";
                            if (rawType is "file" or "attachment" or "upload")
                            {
                                continue;
                            }

                            var key = ReadStringProp(item, "key")
                                      ?? ReadStringProp(item, "id")
                                      ?? ReadStringProp(item, "name");
                            var label = ReadStringProp(item, "label") ?? ReadStringProp(item, "name");

                            var effectiveKey = !string.IsNullOrWhiteSpace(key)
                                ? key!.Trim()
                                : ToSlugKey(label ?? string.Empty, $"col_{idx}");
                            var effectiveLabel = !string.IsNullOrWhiteSpace(label)
                                ? label!.Trim()
                                : effectiveKey;

                            var required = item.TryGetProperty("required", out var reqEl) && reqEl.ValueKind == JsonValueKind.True;
                            var options = ExtractOptionsFromElement(item);

                            result.Add(new LegacyImportTabularColumnSchemaDto
                            {
                                Key = effectiveKey,
                                Label = effectiveLabel,
                                ColumnType = rawType,
                                IsRequired = required,
                                AllowedOptions = options,
                                SampleValue = BuildSampleValue(effectiveLabel, rawType, options),
                            });
                        }
                    }
                }
            }
            catch
            {
                // Ignore malformed JSON and fall back below
            }
        }

        if (result.Count == 0)
        {
            // Fallback columns for seeded radio equipment repeaters that rely on frontend defaults
            var lower = fieldLabel.ToLowerInvariant();
            if (lower.Contains("equipment") || lower.Contains("particular") || lower.Contains("frequency") || lower.Contains("radio") || lower.Contains("transceiver"))
            {
                result.AddRange(new[]
                {
                    new LegacyImportTabularColumnSchemaDto { Key = "makeTypeModel", Label = "Make / Type / Model", ColumnType = "text", IsRequired = true, SampleValue = "ICOM IC-2300H" },
                    new LegacyImportTabularColumnSchemaDto { Key = "serialNumber", Label = "Serial No.", ColumnType = "text", IsRequired = false, SampleValue = "SN-2024-001" },
                    new LegacyImportTabularColumnSchemaDto { Key = "frequency", Label = "Frequency (MHz)", ColumnType = "text", IsRequired = false, SampleValue = "144.500 MHz" },
                    new LegacyImportTabularColumnSchemaDto { Key = "powerOutput", Label = "Power Output (W)", ColumnType = "text", IsRequired = false, SampleValue = "25W" },
                    new LegacyImportTabularColumnSchemaDto { Key = "bandwidthEmission", Label = "Bandwidth / Emission", ColumnType = "text", IsRequired = false, SampleValue = "16K0F3E" },
                });
            }
            else
            {
                result.AddRange(new[]
                {
                    new LegacyImportTabularColumnSchemaDto { Key = "itemDescription", Label = "Item / Particulars", ColumnType = "text", IsRequired = true, SampleValue = "Sample Entry" },
                    new LegacyImportTabularColumnSchemaDto { Key = "specification", Label = "Details / Value", ColumnType = "text", IsRequired = false, SampleValue = "Details" },
                });
            }
        }

        return result;
    }

    private static List<string> ExtractAllowedOptions(FormFieldDto projected)
    {
        var opts = new List<string>();
        if (projected.Options != null)
        {
            foreach (var opt in projected.Options)
            {
                var candidate = !string.IsNullOrWhiteSpace(opt.Label) ? opt.Label.Trim() : opt.Value.Trim();
                if (!string.IsNullOrWhiteSpace(candidate) && !opts.Contains(candidate, StringComparer.OrdinalIgnoreCase))
                {
                    opts.Add(candidate);
                }
            }
        }
        return opts;
    }

    private static List<string> ExtractOptionsFromElement(JsonElement obj)
    {
        var opts = new List<string>();
        if (!obj.TryGetProperty("options", out var optsEl) || optsEl.ValueKind != JsonValueKind.Array)
        {
            return opts;
        }

        foreach (var item in optsEl.EnumerateArray())
        {
            string? candidate = null;
            if (item.ValueKind == JsonValueKind.String)
            {
                candidate = item.GetString()?.Trim();
            }
            else if (item.ValueKind == JsonValueKind.Object)
            {
                candidate = ReadStringProp(item, "label") ?? ReadStringProp(item, "value");
            }

            if (!string.IsNullOrWhiteSpace(candidate) && !opts.Contains(candidate!, StringComparer.OrdinalIgnoreCase))
            {
                opts.Add(candidate!);
            }
        }

        return opts;
    }

    private static bool HasRestrictedAccessPolicy(string? json, string propName)
    {
        if (string.IsNullOrWhiteSpace(json) || !json.TrimStart().StartsWith('{')) return false;
        try
        {
            using var doc = JsonDocument.Parse(json.Trim());
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return false;
            if (!doc.RootElement.TryGetProperty(propName, out var apEl) || apEl.ValueKind != JsonValueKind.Object)
            {
                return false;
            }
            var mode = ReadStringProp(apEl, "mode")?.ToLowerInvariant();
            return mode is "evaluator_only" or "client_readonly" or "readonly_all";
        }
        catch
        {
            return false;
        }
    }

    private static bool IsGloballyExcluded(string? visibilityCondition)
    {
        if (string.IsNullOrWhiteSpace(visibilityCondition)) return false;
        return visibilityCondition.Contains("\"__NONE__\"", StringComparison.OrdinalIgnoreCase)
               || visibilityCondition.Contains("\"excludedVariants\":[\"ALL\"]", StringComparison.OrdinalIgnoreCase);
    }

    private static bool HasRuntimeFieldDependencies(string? visibilityCondition)
    {
        if (string.IsNullOrWhiteSpace(visibilityCondition) || !visibilityCondition.TrimStart().StartsWith('{'))
        {
            return false;
        }
        try
        {
            using var doc = JsonDocument.Parse(visibilityCondition.Trim());
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return false;
            return doc.RootElement.TryGetProperty("fieldDependencies", out var deps) &&
                   deps.ValueKind == JsonValueKind.Array &&
                   deps.GetArrayLength() > 0;
        }
        catch
        {
            return false;
        }
    }

    private static bool HasVariantVisibilityScope(string? visibilityCondition)
    {
        if (string.IsNullOrWhiteSpace(visibilityCondition) || !visibilityCondition.TrimStart().StartsWith('{'))
        {
            return false;
        }
        try
        {
            using var doc = JsonDocument.Parse(visibilityCondition.Trim());
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return false;

            static bool HasNonEmptyProp(JsonElement obj, string name)
            {
                if (!obj.TryGetProperty(name, out var el)) return false;
                if (el.ValueKind == JsonValueKind.String)
                {
                    var s = el.GetString()?.Trim();
                    return !string.IsNullOrEmpty(s) && !string.Equals(s, "ALL", StringComparison.OrdinalIgnoreCase);
                }
                if (el.ValueKind == JsonValueKind.Array)
                {
                    foreach (var item in el.EnumerateArray())
                    {
                        if (item.ValueKind == JsonValueKind.String)
                        {
                            var s = item.GetString()?.Trim();
                            if (!string.IsNullOrEmpty(s) && !string.Equals(s, "ALL", StringComparison.OrdinalIgnoreCase))
                            {
                                return true;
                            }
                        }
                    }
                }
                return false;
            }

            return HasNonEmptyProp(root, "variants")
                || HasNonEmptyProp(root, "variantType")
                || HasNonEmptyProp(root, "applicationTypes")
                || HasNonEmptyProp(root, "variantDescription")
                || HasNonEmptyProp(root, "excludedVariants");
        }
        catch
        {
            return false;
        }
    }

    private static string MakeUniqueExcelSheetName(string rawLabel, HashSet<string> usedNames)
    {
        var cleaned = Regex.Replace(rawLabel ?? "Equipment", @"[\[\]\*\?:/\\']", " ").Trim();
        cleaned = Regex.Replace(cleaned, @"\s+", " ");
        if (string.IsNullOrWhiteSpace(cleaned))
        {
            cleaned = "Equipment";
        }

        var baseName = cleaned.Length > 31 ? cleaned[..31].Trim() : cleaned;
        if (usedNames.Add(baseName))
        {
            return baseName;
        }

        for (int n = 2; n <= 99; n++)
        {
            var suffix = $" {n}";
            var maxBase = 31 - suffix.Length;
            var candidate = (baseName.Length > maxBase ? baseName[..maxBase].Trim() : baseName) + suffix;
            if (usedNames.Add(candidate))
            {
                return candidate;
            }
        }

        var fallback = $"Items_{usedNames.Count + 1}";
        usedNames.Add(fallback);
        return fallback;
    }

    private static string BuildSampleValue(string label, string? fieldType, IReadOnlyList<string> allowedOptions)
    {
        if (allowedOptions.Count > 0) return allowedOptions[0];
        var ft = (fieldType ?? "text").Trim().ToLowerInvariant();
        if (ft == "date") return "2024-01-15";
        if (ft is "number" or "numeric") return "1";
        if (ft == "checkbox") return "Yes";

        var l = label.ToLowerInvariant();
        if (l.Contains("call sign") || l.Contains("callsign")) return "DU1ABC";
        if (l.Contains("freq")) return "144.500 MHz";
        if (l.Contains("power")) return "25W";
        if (l.Contains("serial")) return "SN-2024-001";
        if (l.Contains("model") || l.Contains("make")) return "ICOM IC-2300H";
        if (l.Contains("bandwidth") || l.Contains("emission")) return "16K0F3E";
        if (l.Contains("vessel") || l.Contains("ship")) return "MV Pacific Star";
        if (l.Contains("aircraft")) return "RP-C1234";
        if (l.Contains("station") && l.Contains("class")) return "Class B";
        if (l.Contains("location") || l.Contains("site")) return "San Fernando, La Union";
        if (l.Contains("date")) return "2024-01-15";
        return "Sample Value";
    }

    private static string? ReadStringProp(JsonElement obj, string propName)
    {
        return obj.TryGetProperty(propName, out var el) && el.ValueKind == JsonValueKind.String
            ? el.GetString()?.Trim()
            : null;
    }

    private static string ToSlugKey(string label, string fallback)
    {
        var slug = Regex.Replace((label ?? string.Empty).Trim().ToLowerInvariant(), @"[^a-z0-9]+", "_").Trim('_');
        return string.IsNullOrWhiteSpace(slug) ? fallback : slug;
    }

    private static string NormalizeToken(string s)
    {
        return new string((s ?? string.Empty).Where(char.IsLetterOrDigit).ToArray()).ToLowerInvariant();
    }
}
