using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;
using EDGE.Application.Fees.Calculations;
using EDGE.Application.Forms.Commands.CreateForm;
using EDGE.Application.Forms.Commands.SaveVariantForm;
using EDGE.Application.Forms.Commands.UpdateForm;
using EDGE.Application.Forms.Dtos;
using EDGE.Application.Forms.Helpers;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Domain.Helpers;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Persistence.Repositories;
using EDGE.Infrastructure.Persistence.SeederData;

namespace EDGE.Application.UnitTests.Forms;

public class FieldKeyAndRulesMigrationTests
{
    private static ApplicationDbContext CreateInMemoryContext()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"edge_field_key_tests_{Guid.NewGuid()}")
            .Options;
        return new ApplicationDbContext(options);
    }

    private static async Task<Guid> SeedServiceAsync(ApplicationDbContext ctx)
    {
        var cat = new ServiceCategory
        {
            Id = Guid.NewGuid(),
            Name = "Licensing",
            Code = "LIC",
            Type = ServiceCategoryType.License
        };
        var serviceId = Guid.NewGuid();
        var svc = new Service
        {
            Id = serviceId,
            ServiceCategoryId = cat.Id,
            ServiceCategory = cat,
            Name = "Test Radio License",
            Code = "NTC_FK_TEST",
            Contract = "{}"
        };
        ctx.ServiceCategories.Add(cat);
        ctx.Services.Add(svc);
        await ctx.SaveChangesAsync();
        return serviceId;
    }

    [Fact]
    public void FieldKeyHelper_NormalizesValidatesAndGeneratesDeterministicUniqueKeys()
    {
        FieldKeyHelper.Normalize("Station Class").Should().Be("station_class");
        FieldKeyHelper.Normalize("knownByAnotherName").Should().Be("known_by_another_name");
        FieldKeyHelper.Normalize("1st Floor / Room #2").Should().Be("f_1st_floor_room_2");
        FieldKeyHelper.Normalize("   ").Should().Be("field");

        FieldKeyHelper.IsValid("station_class").Should().BeTrue();
        FieldKeyHelper.IsValid("a1_b2").Should().BeTrue();
        FieldKeyHelper.IsValid("StationClass").Should().BeFalse();
        FieldKeyHelper.IsValid("1_invalid").Should().BeFalse();
        FieldKeyHelper.IsValid("has-dash").Should().BeFalse();
        FieldKeyHelper.IsValid("").Should().BeFalse();

        var used = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        FieldKeyHelper.GenerateUnique("Remarks", "general", used).Should().Be("remarks");
        FieldKeyHelper.GenerateUnique("Remarks", "equipment", used).Should().Be("equipment_remarks");
        FieldKeyHelper.GenerateUnique("Remarks", "equipment", used).Should().Be("remarks_2");
        FieldKeyHelper.GenerateUnique("Remarks", null, used).Should().Be("remarks_3");
    }

    [Fact]
    public void CommonSeederData_FieldsPool_AssignsValidGloballyUniqueFieldKeys()
    {
        var fields = CommonSeederData.GetFieldsPool();
        fields.Should().NotBeEmpty();

        var seenKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var f in fields.Values)
        {
            FieldKeyHelper.IsValid(f.FieldKey).Should().BeTrue(
                $"canonical field '{f.Label}' ({f.Id}) must have a valid snake_case FieldKey, got '{f.FieldKey}'");
            seenKeys.Add(f.FieldKey).Should().BeTrue(
                $"canonical field '{f.Label}' ({f.Id}) has duplicate FieldKey '{f.FieldKey}'");
        }
    }

    [Fact]
    public async Task FormCommandValidators_RejectInvalidDuplicateAndCircularFieldKeyDependencies()
    {
        var createValidator = new CreateFormCommandValidator();
        var updateValidator = new UpdateFormCommandValidator();
        var variantValidator = new SaveVariantFormCommandValidator();

        var serviceId = Guid.NewGuid();
        var idA = Guid.NewGuid();
        var idB = Guid.NewGuid();

        // 1. Invalid FieldKey format rejected
        var invalidKeyCmd = new CreateFormCommand(
            serviceId, "1.0", false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "sec1",
                    Title = "Section 1",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = idA, FieldKey = "Invalid-Key!", Label = "Field A", Type = "text", OrderIndex = 0 }
                    }
                }
            });
        var invalidRes = await createValidator.ValidateAsync(invalidKeyCmd);
        invalidRes.IsValid.Should().BeFalse();
        invalidRes.Errors.Should().Contain(e => e.ErrorMessage.Contains("snake_case"));

        // 2. Duplicate FieldKey inside the same form rejected
        var dupKeyCmd = new UpdateFormCommand(
            Guid.NewGuid(), serviceId, "1.0", false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "sec1",
                    Title = "Section 1",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = idA, FieldKey = "station_class", Label = "Station Class 1", Type = "text", OrderIndex = 0 },
                        new() { FieldId = idB, FieldKey = "station_class", Label = "Station Class 2", Type = "text", OrderIndex = 1 }
                    }
                }
            });
        var dupRes = await updateValidator.ValidateAsync(dupKeyCmd);
        dupRes.IsValid.Should().BeFalse();
        dupRes.Errors.Should().Contain(e => e.ErrorMessage.Contains("Duplicate fieldKey"));

        // 3. Circular dependency referencing fieldKey rejected
        var circularCmd = new SaveVariantFormCommand(
            Guid.NewGuid(),
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "sec1",
                    Title = "Section 1",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new()
                        {
                            FieldId = idA,
                            FieldKey = "field_a",
                            Label = "Field A",
                            Type = "text",
                            OrderIndex = 0,
                            VisibilityCondition = "{\"fieldDependencies\":[{\"fieldKey\":\"field_b\",\"operator\":\"equals\",\"value\":\"Yes\"}]}"
                        },
                        new()
                        {
                            FieldId = idB,
                            FieldKey = "field_b",
                            Label = "Field B",
                            Type = "text",
                            OrderIndex = 1,
                            ValidationRules = "{\"condition\":{\"behaviorRules\":[{\"action\":\"hide\",\"fieldDependencies\":[{\"fieldKey\":\"field_a\",\"operator\":\"is_not_empty\"}]}]}}"
                        }
                    }
                }
            },
            "Variant Form",
            "1.0");
        var cycleRes = await variantValidator.ValidateAsync(circularCmd);
        cycleRes.IsValid.Should().BeFalse();
        cycleRes.Errors.Should().Contain(e => e.ErrorMessage.Contains("Circular field dependency"));
    }

    [Fact]
    public void FieldRuleReferenceHelper_RewritesLegacyFieldIdReferencesToFieldKeyAndStripsFieldId()
    {
        var parentId = Guid.NewGuid();
        var fieldIdToKeyMap = new Dictionary<Guid, string>
        {
            [parentId] = "incident_type"
        };
        var keyRenameMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["old_incident_key"] = "incident_type"
        };

        var legacyValidationRules =
            $$"""
            {
              "condition": {
                "combinator": "AND",
                "fieldDependencies": [
                  { "fieldId": "{{parentId}}", "operator": "equals", "value": "Lost" }
                ],
                "behaviorRules": [
                  {
                    "id": "r1",
                    "action": "disable_on_client",
                    "fieldDependencies": [
                      { "fieldKey": "old_incident_key", "operator": "equals", "value": "Damaged" }
                    ]
                  }
                ]
              },
              "sectionVisibilityCondition": "{\"fieldDependencies\":[{\"fieldId\":\"{{parentId}}\",\"operator\":\"is_not_empty\"}]}",
              "repeaterColumns": [
                { "key": "col1", "label": "Type", "sourceFieldId": "{{parentId}}" }
              ]
            }
            """;

        var rewritten = FieldRuleReferenceHelper.RewriteRuleReferencesToFieldKeys(
            legacyValidationRules,
            fieldIdToKeyMap,
            keyRenameMap);
        rewritten.Should().NotBeNullOrWhiteSpace();
        rewritten.Should().Contain("\"fieldKey\":\"incident_type\"");
        rewritten.Should().Contain("\"sourceFieldKey\":\"incident_type\"");
        rewritten.Should().NotContain($"\"fieldId\":\"{parentId}\"");
        rewritten.Should().NotContain("old_incident_key");

        var targets = FieldRuleReferenceHelper.ExtractDependencyTargets(rewritten);
        targets.Should().Contain(t => t.Target == "incident_type" && t.IsFieldKey);
    }

    [Fact]
    public async Task SaveFormStructure_EnforcesGlobalFieldKeyUniqueness_AutoGeneratesKeys_AndRewritesLegacyRules()
    {
        await using var ctx = CreateInMemoryContext();
        var repo = new FormRepository(ctx);
        var serviceId = await SeedServiceAsync(ctx);

        var parentFieldId = Guid.NewGuid();
        var childFieldId = Guid.NewGuid();
        var form1Id = Guid.NewGuid();

        // Save Form 1 with an explicit FieldKey on parent and a legacy fieldId dependency on child
        await repo.SaveFormStructureAsync(
            form1Id,
            serviceId,
            "1.0",
            false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General",
                    Required = true,
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new()
                        {
                            FieldId = parentFieldId,
                            FieldKey = "application_mode",
                            Label = "Application Mode",
                            Type = "select",
                            OrderIndex = 0
                        },
                        new()
                        {
                            FieldId = childFieldId,
                            Label = "Details",
                            Type = "text",
                            OrderIndex = 1,
                            VisibilityCondition = $"{{\"fieldDependencies\":[{{\"fieldId\":\"{parentFieldId}\",\"operator\":\"equals\",\"value\":\"New\"}}]}}",
                            ValidationRules = $"{{\"condition\":{{\"fieldDependencies\":[{{\"fieldId\":\"{parentFieldId}\",\"operator\":\"equals\",\"value\":\"New\"}}]}}}}"
                        }
                    }
                }
            },
            "Form 1",
            true,
            "form_1_fk",
            null,
            null,
            CancellationToken.None);

        var reloaded = await repo.GetByIdAsync(form1Id, CancellationToken.None);
        reloaded.Should().NotBeNull();
        var savedChildSf = reloaded!.Sections.First().SectionFields.Single(sf => sf.FieldId == childFieldId);
        savedChildSf.Field!.FieldKey.Should().Be("details");
        savedChildSf.VisibilityCondition.Should().Contain("\"fieldKey\":\"application_mode\"");
        savedChildSf.VisibilityCondition.Should().NotContain(parentFieldId.ToString());
        savedChildSf.Field!.ValidationRules.Should().Contain("\"fieldKey\":\"application_mode\"");
        savedChildSf.Field!.ValidationRules.Should().NotContain(parentFieldId.ToString());

        var activeKeys = await repo.GetAllActiveFieldKeysAsync(CancellationToken.None);
        activeKeys.Should().Contain(k => k.FieldId == parentFieldId && k.FieldKey == "application_mode");
        activeKeys.Should().Contain(k => k.FieldId == childFieldId && k.FieldKey == "details");

        // Attempting to save a DIFFERENT Field.Id with the same global FieldKey must throw InvalidOperationException!
        var collidingFieldId = Guid.NewGuid();
        var form2Id = Guid.NewGuid();
        Func<Task> act = () => repo.SaveFormStructureAsync(
            form2Id,
            serviceId,
            "1.0",
            false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "other",
                    Title = "Other",
                    Required = true,
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new()
                        {
                            FieldId = collidingFieldId,
                            FieldKey = "application_mode",
                            Label = "Conflicting Mode",
                            Type = "text",
                            OrderIndex = 0
                        }
                    }
                }
            },
            "Form 2",
            true,
            "form_2_fk",
            null,
            null,
            CancellationToken.None);

        await act.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*application_mode*");
    }

    [Fact]
    public void FormConditionRuntimeEvaluator_EvaluatesFieldKeyRules_AndMaintainsFieldIdFallback()
    {
        var parentId = Guid.NewGuid();
        var keyRuleChildId = Guid.NewGuid();
        var legacyRuleChildId = Guid.NewGuid();

        var parentField = new Field { Id = parentId, FieldKey = "station_class", Label = "Station Class", FieldType = "select" };
        var keyRuleChild = new Field { Id = keyRuleChildId, FieldKey = "duplex_channel", Label = "Duplex Channel", FieldType = "text" };
        var legacyRuleChild = new Field { Id = legacyRuleChildId, FieldKey = "legacy_branch", Label = "Legacy Branch", FieldType = "text" };

        var form = new Form
        {
            Id = Guid.NewGuid(),
            Version = "1.0",
            Sections = new List<FormSection>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    Key = "main",
                    Title = "Main",
                    SectionFields = new List<SectionField>
                    {
                        new() { FieldId = parentId, Field = parentField },
                        new()
                        {
                            FieldId = keyRuleChildId,
                            Field = keyRuleChild,
                            VisibilityCondition = "{\"fieldDependencies\":[{\"fieldKey\":\"station_class\",\"operator\":\"equals\",\"value\":\"FB\"}]}"
                        },
                        new()
                        {
                            FieldId = legacyRuleChildId,
                            Field = legacyRuleChild,
                            VisibilityCondition = $"{{\"fieldDependencies\":[{{\"fieldId\":\"{parentId}\",\"operator\":\"equals\",\"value\":\"FB\"}}]}}"
                        }
                    }
                }
            }
        };

        var submittedMatch = new List<FormFieldValue>
        {
            new() { FieldId = parentId, Field = parentField, Value = "FB" }
        };
        var visibleWhenFb = FormConditionRuntimeEvaluator.ResolveVisibleFieldIds(form, null, submittedMatch);
        visibleWhenFb.Should().Contain(keyRuleChildId);
        visibleWhenFb.Should().Contain(legacyRuleChildId);

        var submittedMismatch = new List<FormFieldValue>
        {
            new() { FieldId = parentId, Field = parentField, Value = "ML" }
        };
        var visibleWhenMl = FormConditionRuntimeEvaluator.ResolveVisibleFieldIds(form, null, submittedMismatch);
        visibleWhenMl.Should().NotContain(keyRuleChildId);
        visibleWhenMl.Should().NotContain(legacyRuleChildId);
    }

    [Fact]
    public void ConditionalComputationRuleEvaluator_MatchesFieldPredicatesByFieldKeyAndLegacyFieldId()
    {
        var fieldId = Guid.NewGuid();
        var ruleByKey = new ServiceVariantComputationRule
        {
            Id = Guid.NewGuid(),
            RuleName = "Match By FieldKey",
            Priority = 1,
            RuleMode = "Primary",
            IsActive = true,
            ConditionsJson = "{\"combinator\":\"AND\",\"predicates\":[{\"source\":\"field\",\"fieldKey\":\"power_tier\",\"operator\":\"equals\",\"value\":\"High\"}]}",
            FormulaExpression = "FEERSL = (LF)(UNIT)(YR)",
            FeeRatesJson = "{\"LF\":1200}"
        };

        var request = new FeeCalculationRequest(
            Activity: "Radio Station License",
            ApplicationType: "NEW",
            ValidityYears: 1,
            NoOfUnits: 1,
            TechnicalContext: new ExtractedTechnicalContext(
                RawFieldValuesById: new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                {
                    [fieldId.ToString()] = "High"
                },
                RawFieldValuesByKey: new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                {
                    ["power_tier"] = "High"
                }),
            ComputationRules: new List<ServiceVariantComputationRule> { ruleByKey });

        var result = ConditionalComputationRuleEvaluator.Evaluate(request);
        result.Should().NotBeNull();
        result!.MatchedRuleName.Should().Be("Match By FieldKey");
        result.Result.TotalAmount.Should().Be(1200m);

        // Legacy fieldId predicate fallback still works
        var ruleById = new ServiceVariantComputationRule
        {
            Id = Guid.NewGuid(),
            RuleName = "Match By Legacy FieldId",
            Priority = 1,
            RuleMode = "Primary",
            IsActive = true,
            ConditionsJson = $"{{\"combinator\":\"AND\",\"predicates\":[{{\"source\":\"field\",\"fieldId\":\"{fieldId}\",\"operator\":\"equals\",\"value\":\"High\"}}]}}",
            FormulaExpression = "FEERSL = (LF)(UNIT)(YR)",
            FeeRatesJson = "{\"LF\":950}"
        };
        var legacyRequest = request with
        {
            ComputationRules = new List<ServiceVariantComputationRule> { ruleById }
        };
        var legacyResult = ConditionalComputationRuleEvaluator.Evaluate(legacyRequest);
        legacyResult.Should().NotBeNull();
        legacyResult!.MatchedRuleName.Should().Be("Match By Legacy FieldId");
        legacyResult.Result.TotalAmount.Should().Be(950m);
    }

    [Fact]
    public async Task AllSeededSectionKeysAndSavedFormSections_UseUniformLowercaseSnakeCase()
    {
        // 1. Verify every canonical FormSectionDef.Key across all seeded forms is valid lowercase snake_case
        foreach (var formDef in FastTrackSeederData.GetAllFormDefs())
        {
            foreach (var sec in formDef.Sections)
            {
                FieldKeyHelper.IsValid(sec.Key).Should().BeTrue(
                    $"seeded section '{sec.Title}' in '{formDef.ServiceKey}' must use lowercase snake_case, got '{sec.Key}'");
            }
        }

        // 2. Verify every contract requiredSections[].key is valid lowercase snake_case
        foreach (var kvp in FastTrackSeederData.GetContractMap())
        {
            using var doc = System.Text.Json.JsonDocument.Parse(
                kvp.Value,
                new System.Text.Json.JsonDocumentOptions { AllowTrailingCommas = true });
            if (doc.RootElement.TryGetProperty("requiredSections", out var reqSecs) &&
                reqSecs.ValueKind == System.Text.Json.JsonValueKind.Array)
            {
                foreach (var entry in reqSecs.EnumerateArray())
                {
                    if (entry.TryGetProperty("key", out var kEl) && kEl.ValueKind == System.Text.Json.JsonValueKind.String)
                    {
                        var key = kEl.GetString() ?? string.Empty;
                        FieldKeyHelper.IsValid(key).Should().BeTrue(
                            $"contract '{kvp.Key}' requiredSection key must use lowercase snake_case, got '{key}'");
                    }
                }
            }
        }

        // 3. Verify FormRepository.SaveFormStructureAsync normalizes camelCase & kebab-case keys to snake_case
        await using var ctx = CreateInMemoryContext();
        var repo = new FormRepository(ctx);
        var serviceId = await SeedServiceAsync(ctx);
        var formId = Guid.NewGuid();

        await repo.SaveFormStructureAsync(
            formId,
            serviceId,
            "1.0",
            false,
            new List<FormSectionDto>
            {
                new() { Key = "examSeminarDetails", Title = "Exam / Seminar Details", OrderIndex = 0, Fields = new() },
                new() { Key = "common-equipment", Title = "Common Equipment", OrderIndex = 1, Fields = new() },
                new() { Key = "Common Equipment", Title = "Common Equipment Copy", OrderIndex = 2, Fields = new() },
            },
            "Section Key Norm Form",
            true,
            "sec_key_norm",
            null,
            null,
            CancellationToken.None);

        var reloaded = await repo.GetByIdAsync(formId, CancellationToken.None);
        reloaded.Should().NotBeNull();
        reloaded!.Sections.OrderBy(s => s.OrderIndex).Select(s => s.Key).Should().Equal(
            "exam_seminar_details",
            "common_equipment",
            "common_equipment_2");
    }

    [Fact]
    public async Task FastTrackFormSeeder_PreservesAdminAddedBranches_AndRewritesLegacyFieldIdRulesToFieldKey()
    {
        await using var ctx = CreateInMemoryContext();
        ctx.Tenants.Add(new Tenant { Id = Guid.NewGuid(), Name = "NTC Central", Code = "NTC-CENTRAL" });
        await ctx.SaveChangesAsync();

        // Initial seed
        await FastTrackSeeder.SeedAsync(ctx);

        var ntc109Form = await ctx.Forms.FirstAsync(f => f.Key == "NTC_1_09");
        ntc109Form.LastModifiedAt = DateTime.UtcNow;

        var existingMainSec = await ctx.FormSections.FirstAsync(s => s.FormId == ntc109Form.Id);

        // Simulate admin-added parent dropdown + 2 conditional branch fields with the SAME label ("Branch Notes")
        // + 2 conditional branch sections with the SAME title ("Option Specs") using legacy fieldId JSON rules!
        var parentDropdownId = Guid.NewGuid();
        var branchFieldAId = Guid.NewGuid();
        var branchFieldBId = Guid.NewGuid();
        var branchSecAId = Guid.NewGuid();
        var branchSecBId = Guid.NewGuid();
        var branchSecChildId = Guid.NewGuid();

        var condA = $"{{\"fieldDependencies\":[{{\"fieldId\":\"{parentDropdownId}\",\"operator\":\"equals\",\"value\":\"Option A\"}}]}}";
        var condB = $"{{\"fieldDependencies\":[{{\"fieldId\":\"{parentDropdownId}\",\"operator\":\"equals\",\"value\":\"Option B\"}}]}}";

        ctx.Fields.AddRange(
            new Field
            {
                Id = parentDropdownId,
                FieldKey = "custom_branch_trigger",
                Label = "Custom Branch Trigger",
                FieldType = "select",
                ValidationRules = "{\"options\":[{\"label\":\"Option A\",\"value\":\"Option A\"},{\"label\":\"Option B\",\"value\":\"Option B\"}]}"
            },
            new Field
            {
                Id = branchFieldAId,
                FieldKey = "branch_notes_a",
                Label = "Branch Notes",
                FieldType = "text",
                ValidationRules = $"{{\"condition\":{condA}}}"
            },
            new Field
            {
                Id = branchFieldBId,
                FieldKey = "branch_notes_b",
                Label = "Branch Notes",
                FieldType = "text",
                ValidationRules = $"{{\"condition\":{condB}}}"
            },
            new Field
            {
                Id = branchSecChildId,
                FieldKey = "branch_sec_detail",
                Label = "Branch Detail",
                FieldType = "text",
                ValidationRules = "{}"
            });

        ctx.FormSections.AddRange(
            new FormSection
            {
                Id = branchSecAId,
                FormId = ntc109Form.Id,
                Key = "optionSpecsA",
                Title = "Option Specs",
                OrderIndex = 10,
                MetadataJson = $"{{\"visibilityCondition\":{System.Text.Json.JsonSerializer.Serialize(condA)}}}"
            },
            new FormSection
            {
                Id = branchSecBId,
                FormId = ntc109Form.Id,
                Key = "optionSpecsB",
                Title = "Option Specs",
                OrderIndex = 11,
                MetadataJson = $"{{\"visibilityCondition\":{System.Text.Json.JsonSerializer.Serialize(condB)}}}"
            });

        ctx.SectionFields.AddRange(
            new SectionField { FormSectionId = existingMainSec.Id, FieldId = parentDropdownId, OrderIndex = 50 },
            new SectionField { FormSectionId = existingMainSec.Id, FieldId = branchFieldAId, OrderIndex = 51, VisibilityCondition = condA },
            new SectionField { FormSectionId = existingMainSec.Id, FieldId = branchFieldBId, OrderIndex = 52, VisibilityCondition = condB },
            new SectionField { FormSectionId = branchSecAId, FieldId = branchSecChildId, OrderIndex = 0 });
        await ctx.SaveChangesAsync();

        // Act: Simulate deploying new backend and running startup seeder
        await FastTrackFormSeeder.SeedFormsInternalAsync(ctx);

        // Assert 1: Both admin-added branch sections sharing the same title are preserved AND normalized to snake_case
        var keptBranchSecA = await ctx.FormSections.FindAsync(branchSecAId);
        var keptBranchSecB = await ctx.FormSections.FindAsync(branchSecBId);
        keptBranchSecA.Should().NotBeNull();
        keptBranchSecB.Should().NotBeNull();
        keptBranchSecA!.Key.Should().Be("option_specs_a");
        keptBranchSecB!.Key.Should().Be("option_specs_b");
        keptBranchSecA.MetadataJson.Should().Contain("custom_branch_trigger");
        keptBranchSecA.MetadataJson.Should().NotContain(parentDropdownId.ToString());
        keptBranchSecB.MetadataJson.Should().Contain("custom_branch_trigger");
        keptBranchSecB.MetadataJson.Should().NotContain(parentDropdownId.ToString());

        // Assert 2: Both admin-added branch fields sharing the same label & type are preserved AND rewritten to fieldKey
        var keptSfA = await ctx.SectionFields.SingleOrDefaultAsync(sf => sf.FormSectionId == existingMainSec.Id && sf.FieldId == branchFieldAId);
        var keptSfB = await ctx.SectionFields.SingleOrDefaultAsync(sf => sf.FormSectionId == existingMainSec.Id && sf.FieldId == branchFieldBId);
        keptSfA.Should().NotBeNull();
        keptSfB.Should().NotBeNull();
        keptSfA!.VisibilityCondition.Should().Contain("\"fieldKey\":\"custom_branch_trigger\"");
        keptSfA.VisibilityCondition.Should().NotContain(parentDropdownId.ToString());
        keptSfB!.VisibilityCondition.Should().Contain("\"fieldKey\":\"custom_branch_trigger\"");
        keptSfB.VisibilityCondition.Should().NotContain(parentDropdownId.ToString());

        var keptFieldA = await ctx.Fields.FindAsync(branchFieldAId);
        var keptFieldB = await ctx.Fields.FindAsync(branchFieldBId);
        keptFieldA!.ValidationRules.Should().Contain("\"fieldKey\":\"custom_branch_trigger\"");
        keptFieldA.ValidationRules.Should().NotContain(parentDropdownId.ToString());
        keptFieldB!.ValidationRules.Should().Contain("\"fieldKey\":\"custom_branch_trigger\"");
        keptFieldB.ValidationRules.Should().NotContain(parentDropdownId.ToString());
    }

    [Fact]
    public async Task AllFormHandlers_ReturnPersistedFieldKey_AndEditingPreservesExistingKeyWhileNewFieldGetsDistinctKey()
    {
        await using var ctx = CreateInMemoryContext();
        var repo = new FormRepository(ctx);
        var contractValidator = new EDGE.Application.Forms.Services.ContractFormValidator();
        var mockUow = new Moq.Mock<EDGE.Application.Common.Interfaces.IUnitOfWork>();
        mockUow.Setup(u => u.SaveChangesAsync(Moq.It.IsAny<CancellationToken>())).ReturnsAsync(() => ctx.SaveChanges());

        var category = new ServiceCategory { Id = Guid.NewGuid(), Name = "Licensing", Code = "LIC", Type = ServiceCategoryType.License };
        var svcId = Guid.NewGuid();
        var svc = new Service { Id = svcId, ServiceCategoryId = category.Id, ServiceCategory = category, Name = "Edit Key Test", Code = "EDIT_KEY_TEST", Contract = "{}" };
        ctx.ServiceCategories.Add(category);
        ctx.Services.Add(svc);
        await ctx.SaveChangesAsync();

        var existingFieldId = Guid.NewGuid();
        var formId = Guid.NewGuid();

        // 1. CreateForm returns persisted FieldKey
        var createHandler = new EDGE.Application.Forms.Commands.CreateForm.CreateFormCommandHandler(repo);
        var created = await createHandler.Handle(new EDGE.Application.Forms.Commands.CreateForm.CreateFormCommand(
            svcId,
            "1.0",
            false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = existingFieldId, FieldKey = "official_call_sign", Label = "Call Sign", Type = "text", IsRequired = true, OrderIndex = 0 }
                    }
                }
            },
            "Edit Key Form",
            true,
            "EDIT_KEY_TEST"), CancellationToken.None);

        created.Sections[0].Fields[0].FieldKey.Should().Be("official_call_sign");
        formId = created.FormId;

        // 2. GetFormWorkspace, GetFormById, GetForms all return persisted FieldKey (never empty!)
        var wsRes = await new EDGE.Application.Forms.Queries.GetFormWorkspace.GetFormWorkspaceQueryHandler(repo, contractValidator)
            .Handle(new EDGE.Application.Forms.Queries.GetFormWorkspace.GetFormWorkspaceQuery(formId), CancellationToken.None);
        wsRes.Succeeded.Should().BeTrue();
        wsRes.Data!.Form.Sections[0].Fields[0].FieldKey.Should().Be("official_call_sign");

        var byIdRes = await new EDGE.Application.Forms.Queries.GetFormById.GetFormByIdQueryHandler(repo, contractValidator)
            .Handle(new EDGE.Application.Forms.Queries.GetFormById.GetFormByIdQuery(formId), CancellationToken.None);
        byIdRes.Succeeded.Should().BeTrue();
        byIdRes.Data!.Sections[0].Fields[0].FieldKey.Should().Be("official_call_sign");

        var listRes = await new EDGE.Application.Forms.Queries.GetForms.GetFormsQueryHandler(repo, contractValidator)
            .Handle(new EDGE.Application.Forms.Queries.GetForms.GetFormsQuery(ServiceId: svcId), CancellationToken.None);
        listRes.Data!.First().Sections[0].Fields[0].FieldKey.Should().Be("official_call_sign");

        // 3. Modify form: edit existing field's label (omitting FieldKey or sending same key) AND insert a brand-new field ABOVE it
        var newFieldId = Guid.NewGuid();
        var updateHandler = new EDGE.Application.Forms.Commands.UpdateForm.UpdateFormCommandHandler(repo, contractValidator);
        var updated = await updateHandler.Handle(new EDGE.Application.Forms.Commands.UpdateForm.UpdateFormCommand(
            formId,
            svcId,
            "1.0",
            false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = newFieldId, FieldKey = string.Empty, Label = "Call Sign", Type = "text", IsRequired = false, OrderIndex = 0 },
                        new() { FieldId = existingFieldId, FieldKey = "official_call_sign", Label = "Updated Call Sign Label", Type = "text", IsRequired = true, OrderIndex = 1 }
                    }
                }
            },
            "Edit Key Form",
            true,
            "EDIT_KEY_TEST"), CancellationToken.None);

        updated.Succeeded.Should().BeTrue();
        var updatedFields = updated.Data!.Sections[0].Fields;
        updatedFields.Single(f => f.FieldId == existingFieldId).FieldKey.Should().Be("official_call_sign", "editing an existing field must keep its original persisted FieldKey");
        updatedFields.Single(f => f.FieldId == newFieldId).FieldKey.Should().NotBeNullOrWhiteSpace();
        updatedFields.Single(f => f.FieldId == newFieldId).FieldKey.Should().NotBe("official_call_sign");

        // 4. DuplicateForm also returns persisted FieldKey
        var dupRes = await new EDGE.Application.Forms.Commands.DuplicateForm.DuplicateFormCommandHandler(repo, mockUow.Object)
            .Handle(new EDGE.Application.Forms.Commands.DuplicateForm.DuplicateFormCommand(formId, "2.0"), CancellationToken.None);
        dupRes.Succeeded.Should().BeTrue();
        dupRes.Data!.Sections[0].Fields.Single(f => f.FieldId == existingFieldId).FieldKey.Should().Be("official_call_sign");
    }
}
