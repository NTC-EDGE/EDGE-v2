using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;
using EDGE.Application.Forms.Commands.SaveVariantForm;
using EDGE.Application.Forms.Commands.UpdateForm;
using EDGE.Application.Forms.Dtos;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Persistence.Repositories;

namespace EDGE.Application.UnitTests.Forms;

public class FormBuilderEnhancementsTests
{
    private static ApplicationDbContext CreateInMemoryContext()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"edge_form_enhancements_{Guid.NewGuid()}")
            .Options;
        return new ApplicationDbContext(options);
    }

    private static async Task<Guid> SeedServiceAsync(ApplicationDbContext ctx)
    {
        var cat = new ServiceCategory
        {
            Id = Guid.NewGuid(),
            Name = "Permits",
            Code = "PRM",
            Type = ServiceCategoryType.Permit
        };
        var serviceId = Guid.NewGuid();
        var svc = new Service
        {
            Id = serviceId,
            ServiceCategoryId = cat.Id,
            ServiceCategory = cat,
            Name = "Test Permit Service",
            Code = "NTC_TEST",
            Contract = "{}"
        };
        ctx.ServiceCategories.Add(cat);
        ctx.Services.Add(svc);
        await ctx.SaveChangesAsync();
        return serviceId;
    }

    [Fact]
    public async Task SaveFormStructure_PersistsSectionMetadataJson_EvenWhenSectionHasZeroFields()
    {
        await using var ctx = CreateInMemoryContext();
        var repo = new FormRepository(ctx);

        var serviceId = await SeedServiceAsync(ctx);
        var formId = Guid.NewGuid();
        var metaJson = "{\"visibilityCondition\":\"{\\\"variants\\\":[\\\"Renewal\\\"]}\",\"accessPolicy\":{\"mode\":\"evaluator_only\",\"requiredForEvaluator\":true}}";

        var saved = await repo.SaveFormStructureAsync(
            formId,
            serviceId,
            "1.0",
            false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "official_evaluation",
                    Title = "Official NTC Evaluation",
                    Required = false,
                    OrderIndex = 0,
                    MetadataJson = metaJson,
                    Fields = new List<FormFieldDto>() // 0 fields!
                }
            },
            "Test Form",
            true,
            "test_form_empty_sec",
            null,
            null,
            CancellationToken.None);

        var reloaded = await repo.GetByIdAsync(saved.Id, CancellationToken.None);
        reloaded.Should().NotBeNull();
        reloaded!.Sections.Should().HaveCount(1);
        var sec = reloaded.Sections.First();
        sec.MetadataJson.Should().NotBeNullOrWhiteSpace();
        sec.MetadataJson.Should().Contain("evaluator_only");
        FormSectionDto.ExtractSectionVisibilityCondition(sec).Should().Contain("Renewal");
    }

    [Fact]
    public async Task SaveFormStructure_PreservesDistinctFieldsSharingSameLabelAndType()
    {
        await using var ctx = CreateInMemoryContext();
        var repo = new FormRepository(ctx);

        var serviceId = await SeedServiceAsync(ctx);
        var formId = Guid.NewGuid();
        var remarksId1 = Guid.NewGuid();
        var remarksId2 = Guid.NewGuid();

        var saved = await repo.SaveFormStructureAsync(
            formId,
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
                        new() { FieldId = remarksId1, Label = "Remarks", Type = "text", OrderIndex = 0 },
                        new() { FieldId = remarksId2, Label = "Remarks", Type = "text", OrderIndex = 1 },
                    }
                }
            },
            "Dup Label Form",
            true,
            "dup_label_form",
            null,
            null,
            CancellationToken.None);

        var reloaded = await repo.GetByIdAsync(saved.Id, CancellationToken.None);
        reloaded.Should().NotBeNull();
        reloaded!.Sections.First().SectionFields.Should().HaveCount(2);
        reloaded.Sections.First().SectionFields.Select(sf => sf.FieldId)
            .Should().Contain(new[] { remarksId1, remarksId2 });
    }

    [Fact]
    public async Task SaveVariantForm_PreservesAccessPolicyAndRepeaterColumnsOverride_WithoutMutatingBaseField()
    {
        await using var ctx = CreateInMemoryContext();
        var repo = new FormRepository(ctx);

        var serviceId = await SeedServiceAsync(ctx);
        var variantId = Guid.NewGuid();
        var sharedFieldId = Guid.NewGuid();

        ctx.ServiceVariants.Add(new ServiceVariant
        {
            Id = variantId,
            ServiceId = serviceId,
            Description = "Renewal Variant",
            Type = ServiceVariantType.Renewal
        });
        await ctx.SaveChangesAsync();

        var baseForm = await repo.SaveFormStructureAsync(
            Guid.NewGuid(),
            serviceId,
            "1.0",
            false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "details",
                    Title = "Details",
                    Required = true,
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new()
                        {
                            FieldId = sharedFieldId,
                            Label = "Assigned Call Sign",
                            Type = "text",
                            OrderIndex = 0,
                            ValidationRules = "{\"placeholder\":\"Base placeholder\"}"
                        }
                    }
                }
            },
            "Base Form",
            true,
            "base_form_access",
            null,
            null,
            CancellationToken.None);

        var variantForm = await repo.SaveFormStructureAsync(
            Guid.NewGuid(),
            serviceId,
            "1.0",
            false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "details",
                    Title = "Details",
                    Required = true,
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new()
                        {
                            FieldId = sharedFieldId,
                            Label = "Assigned Call Sign",
                            Type = "text",
                            OrderIndex = 0,
                            ValidationRules = "{\"placeholder\":\"Base placeholder\",\"accessPolicy\":{\"mode\":\"client_readonly\",\"clientDisabledNotice\":\"NTC Evaluator only\"}}"
                        }
                    }
                }
            },
            "Renewal Form",
            true,
            $"var_{variantId}",
            variantId,
            baseForm.Id,
            CancellationToken.None);

        var variantEntity = await ctx.ServiceVariants.FirstAsync(v => v.Id == variantId);
        var loadedVariant = await repo.GetByIdAsync(variantForm.Id, CancellationToken.None);
        var sf = loadedVariant!.Sections.First().SectionFields.First();
        var dtoForVariant = FormFieldDto.FromSectionField(sf, variantEntity, variantForm.Id);

        dtoForVariant.ValidationRules.Should().Contain("client_readonly");
        // Base field itself must not have top-level accessPolicy mutated
        var rawField = await ctx.Fields.AsNoTracking().FirstAsync(f => f.Id == sharedFieldId);
        rawField.ValidationRules.Should().Contain("variantOverrides");
    }

    [Fact]
    public void Validators_RejectCircularFieldDependencies_AndMalformedMetadataJson()
    {
        var fieldA = Guid.NewGuid();
        var fieldB = Guid.NewGuid();

        var cyclicSections = new List<FormSectionDto>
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
                        FieldId = fieldA,
                        Label = "Field A",
                        Type = "text",
                        VisibilityCondition = $"{{\"fieldDependencies\":[{{\"fieldId\":\"{fieldB}\",\"operator\":\"equals\",\"value\":\"Yes\"}}]}}"
                    },
                    new()
                    {
                        FieldId = fieldB,
                        Label = "Field B",
                        Type = "text",
                        VisibilityCondition = $"{{\"fieldDependencies\":[{{\"fieldId\":\"{fieldA}\",\"operator\":\"equals\",\"value\":\"Yes\"}}]}}"
                    }
                }
            }
        };

        var variantValidator = new SaveVariantFormCommandValidator();
        var cyclicRes = variantValidator.Validate(new SaveVariantFormCommand(Guid.NewGuid(), cyclicSections));
        cyclicRes.IsValid.Should().BeFalse();
        cyclicRes.Errors.Should().Contain(e => e.ErrorMessage.Contains("Circular field dependency"));

        var updateValidator = new UpdateFormCommandValidator();
        var badMetaSections = new List<FormSectionDto>
        {
            new()
            {
                Key = "sec1",
                Title = "Section 1",
                MetadataJson = "not-a-json-object",
                Fields = new List<FormFieldDto>()
            }
        };
        var badMetaRes = updateValidator.Validate(new UpdateFormCommand(
            Guid.NewGuid(),
            Guid.NewGuid(),
            "1.0",
            false,
            badMetaSections));
        badMetaRes.IsValid.Should().BeFalse();
        badMetaRes.Errors.Should().Contain(e => e.ErrorMessage.Contains("MetadataJson"));
    }

    [Fact]
    public void GetFormByVariantId_PreserveRuntimeSectionCondition_RetainsFieldDependenciesOnInheritedVariants()
    {
        var dropdownId = Guid.NewGuid();
        var mixedSecVis =
            $"{{\"variants\":[\"Renewal\"],\"fieldDependencies\":[{{\"fieldId\":\"{dropdownId}\",\"operator\":\"equals\",\"value\":\"Option 1\"}}]}}";

        var preserved = EDGE.Application.Forms.Queries.GetFormByVariantId.GetFormByVariantIdQueryHandler
            .PreserveRuntimeSectionCondition(mixedSecVis, isCustomized: false);

        preserved.Should().NotBeNullOrWhiteSpace();
        preserved.Should().Contain("fieldDependencies");
        preserved.Should().Contain("Option 1");
        preserved.Should().NotContain("\"variants\"");

        var staticOnly = "{\"variants\":[\"Renewal\"]}";
        var stripped = EDGE.Application.Forms.Queries.GetFormByVariantId.GetFormByVariantIdQueryHandler
            .PreserveRuntimeSectionCondition(staticOnly, isCustomized: false);
        stripped.Should().BeNull();

        // SanitizeSectionMetadataJson must keep metadataJson.visibilityCondition synchronized
        // with the stripped runtime condition while preserving accessPolicy!
        var rawMeta = System.Text.Json.JsonSerializer.Serialize(new
        {
            visibilityCondition = mixedSecVis,
            accessPolicy = new { mode = "client_readonly" }
        });
        var sanitizedMeta = EDGE.Application.Forms.Queries.GetFormByVariantId.GetFormByVariantIdQueryHandler
            .SanitizeSectionMetadataJson(rawMeta, preserved, isCustomized: false);
        sanitizedMeta.Should().NotBeNullOrWhiteSpace();
        sanitizedMeta.Should().Contain("fieldDependencies");
        sanitizedMeta.Should().Contain("client_readonly");
        sanitizedMeta.Should().NotContain("\\\"variants\\\"");
    }

    [Fact]
    public async Task UpdateForm_PreservesAddedRepeaterLinkedToParentDropdown_AlongsideCanonicalSeededRepeater_AndSyncsToVariant()
    {
        await using var ctx = CreateInMemoryContext();
        var repo = new FormRepository(ctx);
        var variantRepo = new ServiceVariantRepository(ctx);
        var contractValidator = new EDGE.Application.Forms.Services.ContractFormValidator();

        var serviceId = await SeedServiceAsync(ctx);
        var variant = new ServiceVariant
        {
            Id = Guid.NewGuid(),
            ServiceId = serviceId,
            Description = "Radio License",
            Type = ServiceVariantType.New
        };
        ctx.ServiceVariants.Add(variant);
        await ctx.SaveChangesAsync();

        var baseFormId = Guid.NewGuid();
        var parentDropdownId = Guid.Parse("fd000000-0000-0000-0000-000000000101");
        var canonicalRepeaterId = Guid.Parse("fd000000-0000-0000-0000-000000000030");
        var addedRepeaterId = Guid.NewGuid();

        var initialSections = new List<FormSectionDto>
        {
            new()
            {
                Key = "equipment",
                Title = "Particulars of Equipment",
                Required = true,
                OrderIndex = 0,
                Fields = new List<FormFieldDto>
                {
                    new()
                    {
                        FieldId = parentDropdownId,
                        Label = "Station Class",
                        Type = "select",
                        OrderIndex = 0,
                        ValidationRules = "{\"options\":[{\"id\":\"o1\",\"label\":\"RT\",\"value\":\"RT\"},{\"id\":\"o2\",\"label\":\"FX\",\"value\":\"FX\"}]}"
                    },
                    new()
                    {
                        FieldId = canonicalRepeaterId,
                        Label = "Particulars of Equipment",
                        Type = "repeater",
                        OrderIndex = 1,
                        ValidationRules = "{\"repeaterColumns\":[{\"key\":\"make\",\"label\":\"Make\",\"type\":\"text\"}]}"
                    }
                }
            }
        };

        await repo.SaveFormStructureAsync(
            baseFormId, serviceId, "1.0", false, initialSections,
            "NTC Base Form", true, "ntc_base_rep", null, null, CancellationToken.None);

        // Customize the variant so SyncBaseFormToVariantFormsAsync runs and calls SaveChangesAsync on UpdateForm
        var saveVariantHandler = new SaveVariantFormCommandHandler(variantRepo, repo);
        await saveVariantHandler.Handle(new SaveVariantFormCommand(
            variant.Id, initialSections, "Variant Form", "1.0", true), CancellationToken.None);

        // Admin adds a brand-new Repeater Table in the same section with the SAME label, linked to parent dropdown option "RT"
        var linkedVis = $"{{\"fieldDependencies\":[{{\"fieldId\":\"{parentDropdownId}\",\"operator\":\"equals\",\"value\":\"RT\"}}]}}";
        var updatedSections = new List<FormSectionDto>
        {
            new()
            {
                Key = "equipment",
                Title = "Particulars of Equipment",
                Required = true,
                OrderIndex = 0,
                Fields = new List<FormFieldDto>
                {
                    initialSections[0].Fields[0],
                    initialSections[0].Fields[1],
                    new()
                    {
                        FieldId = addedRepeaterId,
                        Label = "Particulars of Equipment",
                        Type = "repeater",
                        OrderIndex = 2,
                        VisibilityCondition = linkedVis,
                        ValidationRules = $"{{\"repeaterColumns\":[{{\"key\":\"freq\",\"label\":\"Frequency\",\"type\":\"text\"}}],\"condition\":{linkedVis}}}"
                    }
                }
            }
        };

        var updateHandler = new UpdateFormCommandHandler(repo, contractValidator);
        var updateRes = await updateHandler.Handle(new UpdateFormCommand(
            baseFormId, serviceId, "1.0", false, updatedSections,
            "NTC Base Form", true, "ntc_base_rep", null, null, PropagateToCustomizedVariants: false), CancellationToken.None);

        updateRes.Succeeded.Should().BeTrue();
        var returnedFieldIds = updateRes.Data!.Sections.SelectMany(s => s.Fields).Select(f => f.FieldId).ToList();
        returnedFieldIds.Should().Contain(canonicalRepeaterId);
        returnedFieldIds.Should().Contain(addedRepeaterId, "newly added repeater linked to parent dropdown must not be dropped on save");

        // Reload from DB to verify EF Core change tracker did NOT physically delete the added repeater
        var reloadedBase = await repo.GetByIdAsync(baseFormId, CancellationToken.None);
        var persistedBaseIds = reloadedBase!.Sections.SelectMany(s => s.SectionFields).Select(sf => sf.FieldId).ToList();
        persistedBaseIds.Should().Contain(addedRepeaterId);

        // Synced variant form must also contain the newly added repeater
        var reloadedVariant = await repo.GetActiveVariantFormAsync(variant.Id, CancellationToken.None);
        var persistedVariantIds = reloadedVariant!.Sections.SelectMany(s => s.SectionFields).Select(sf => sf.FieldId).ToList();
        persistedVariantIds.Should().Contain(addedRepeaterId);
    }

    [Fact]
    public async Task SaveFormStructure_AndDuplicateForm_PreserveDistinctConditionalBranchSectionsSharingSameTitle()
    {
        await using var ctx = CreateInMemoryContext();
        var repo = new FormRepository(ctx);
        var mockUow = new Moq.Mock<EDGE.Application.Common.Interfaces.IUnitOfWork>();
        mockUow.Setup(u => u.SaveChangesAsync(Moq.It.IsAny<CancellationToken>()))
            .ReturnsAsync(() => ctx.SaveChanges());

        var serviceId = await SeedServiceAsync(ctx);
        var formId = Guid.NewGuid();
        var dropdownId = Guid.NewGuid();
        var repeater1Id = Guid.NewGuid();
        var repeater2Id = Guid.NewGuid();

        var vis1 = $"{{\"fieldDependencies\":[{{\"fieldId\":\"{dropdownId}\",\"operator\":\"equals\",\"value\":\"Option A\"}}]}}";
        var vis2 = $"{{\"fieldDependencies\":[{{\"fieldId\":\"{dropdownId}\",\"operator\":\"equals\",\"value\":\"Option B\"}}]}}";
        var meta1 = System.Text.Json.JsonSerializer.Serialize(new { visibilityCondition = vis1 });
        var meta2 = System.Text.Json.JsonSerializer.Serialize(new { visibilityCondition = vis2 });

        var saved = await repo.SaveFormStructureAsync(
            formId,
            serviceId,
            "1.0",
            false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "main",
                    Title = "Main",
                    Required = true,
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = dropdownId, Label = "Category", Type = "select", OrderIndex = 0 }
                    }
                },
                new()
                {
                    Key = "equipment-details",
                    Title = "Equipment Details",
                    Required = false,
                    OrderIndex = 1,
                    VisibilityCondition = vis1,
                    MetadataJson = meta1,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = repeater1Id, Label = "Equipment Inventory / Specifications", Type = "repeater", OrderIndex = 0 }
                    }
                },
                new()
                {
                    Key = "equipment-details-2",
                    Title = "Equipment Details",
                    Required = false,
                    OrderIndex = 2,
                    VisibilityCondition = vis2,
                    MetadataJson = meta2,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = repeater2Id, Label = "Equipment Inventory / Specifications", Type = "repeater", OrderIndex = 0 }
                    }
                }
            },
            "Branch Sections Form",
            true,
            "branch_sec_form",
            null,
            null,
            CancellationToken.None);

        saved.Sections.Should().HaveCount(3, "distinct conditional branch sections sharing a title must not be merged");
        var sec1 = saved.Sections.First(s => s.Key == "equipment-details");
        var sec2 = saved.Sections.First(s => s.Key == "equipment-details-2");
        FormSectionDto.ExtractSectionVisibilityCondition(sec1).Should().Contain("Option A");
        FormSectionDto.ExtractSectionVisibilityCondition(sec2).Should().Contain("Option B");

        // Duplicating the form version must preserve section MetadataJson & branch conditions
        var dupHandler = new EDGE.Application.Forms.Commands.DuplicateForm.DuplicateFormCommandHandler(repo, mockUow.Object);
        var dupRes = await dupHandler.Handle(
            new EDGE.Application.Forms.Commands.DuplicateForm.DuplicateFormCommand(formId, "2.0"),
            CancellationToken.None);

        dupRes.Succeeded.Should().BeTrue();
        dupRes.Data!.Sections.Should().HaveCount(3);
        dupRes.Data.Sections.First(s => s.Key == "equipment-details").VisibilityCondition.Should().Contain("Option A");
        dupRes.Data.Sections.First(s => s.Key == "equipment-details-2").VisibilityCondition.Should().Contain("Option B");
    }
}
