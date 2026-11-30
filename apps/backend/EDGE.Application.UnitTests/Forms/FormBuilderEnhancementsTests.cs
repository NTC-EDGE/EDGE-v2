using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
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
}
