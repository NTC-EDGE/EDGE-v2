using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Forms.Commands.ActivateForm;
using EDGE.Application.Forms.Commands.DeleteForm;
using EDGE.Application.Forms.Commands.DuplicateForm;
using EDGE.Application.Forms.Commands.SaveVariantForm;
using EDGE.Application.Forms.Commands.UpdateForm;
using EDGE.Application.Forms.Dtos;
using EDGE.Application.Forms.Queries.GetFormById;
using EDGE.Application.Forms.Queries.GetFormByVariantId;
using EDGE.Application.Forms.Queries.GetForms;
using EDGE.Application.Forms.Queries.GetFormSummaries;
using EDGE.Application.Forms.Queries.GetFormFilterOptions;
using EDGE.Application.Forms.Queries.GetFormWorkspace;
using EDGE.Application.Forms.Services;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Persistence.Repositories;

namespace EDGE.Application.UnitTests.Forms;

public class BaseAndVariantFormSupersetSyncTests
{
    private static ApplicationDbContext CreateDbContext()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase(databaseName: Guid.NewGuid().ToString())
            .Options;
        return new ApplicationDbContext(options);
    }

    [Fact]
    public async Task SaveVariantForm_NewFieldReflectsInBaseForm_AndPreservesBaseFieldLabel()
    {
        using var context = CreateDbContext();
        var formRepo = new FormRepository(context);
        var variantRepo = new ServiceVariantRepository(context);
        var serviceRepo = new ServiceRepository(context);
        var contractValidator = new ContractFormValidator();

        var category = new ServiceCategory { Id = Guid.NewGuid(), Name = "Licensing", Code = "LIC", Type = ServiceCategoryType.License };
        var serviceId = Guid.NewGuid();
        var service = new Service { Id = serviceId, ServiceCategoryId = category.Id, ServiceCategory = category, Name = "Commercial ROC", Code = "NTC_1_02", Contract = "{}" };
        var varNew = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Type = ServiceVariantType.New, Description = "Commercial ROC" };
        var varRenewal = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Type = ServiceVariantType.Renewal, Description = "Commercial ROC" };

        context.ServiceCategories.Add(category);
        context.Services.Add(service);
        context.ServiceVariants.AddRange(varNew, varRenewal);
        await context.SaveChangesAsync();

        var baseFieldId = Guid.NewGuid();
        var baseFormId = Guid.NewGuid();

        await formRepo.SaveFormStructureAsync(
            baseFormId,
            serviceId,
            "1.0",
            false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General Information",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = baseFieldId, Label = "Applicant Name", Type = "text", IsRequired = true, OrderIndex = 0 }
                    }
                }
            },
            "NTC 1-02: Commercial ROC",
            true,
            "NTC_1_02");

        // Customize Renewal variant: rename base field label AND add a new Renewal-only field
        var renewalExtraFieldId = Guid.NewGuid();
        var saveVariantHandler = new SaveVariantFormCommandHandler(variantRepo, formRepo);
        var saveRes = await saveVariantHandler.Handle(new SaveVariantFormCommand(
            varRenewal.Id,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General Information",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = baseFieldId, Label = "Renewing Licensee Name", Type = "text", IsRequired = true, OrderIndex = 0 },
                        new() { FieldId = renewalExtraFieldId, Label = "Renewal Logbook Reference No.", Type = "text", IsRequired = true, OrderIndex = 1 }
                    }
                }
            },
            "Commercial ROC Renewal Form",
            "1.0",
            true), CancellationToken.None);

        saveRes.Succeeded.Should().BeTrue();

        // Load Base Form ("All Sections & Fields") -> MUST contain BOTH fields, while Base Field keeps original "Applicant Name"!
        var getByIdHandler = new GetFormByIdQueryHandler(formRepo, contractValidator);
        var baseRes = await getByIdHandler.Handle(new GetFormByIdQuery(baseFormId), CancellationToken.None);

        baseRes.Succeeded.Should().BeTrue();
        var baseFields = baseRes.Data!.Sections.SelectMany(s => s.Fields).ToList();
        baseFields.Should().HaveCount(2);

        var baseNameField = baseFields.First(f => f.FieldId == baseFieldId);
        baseNameField.Label.Should().Be("Applicant Name", "shared Base Form label must not be globally overwritten by a single variant edit");

        var syncedVariantField = baseFields.First(f => f.FieldId == renewalExtraFieldId);
        syncedVariantField.Label.Should().Be("Renewal Logbook Reference No.");
        syncedVariantField.VisibilityCondition.Should().Contain(varRenewal.Id.ToString());
        FormRepository.IsConditionApplicableToVariant(syncedVariantField.VisibilityCondition, varRenewal).Should().BeTrue();
        FormRepository.IsConditionApplicableToVariant(syncedVariantField.VisibilityCondition, varNew).Should().BeFalse();

        // Load Renewal Variant Form -> resolves overridden label "Renewing Licensee Name" + extra field
        var getVarHandler = new GetFormByVariantIdQueryHandler(variantRepo, formRepo, serviceRepo, contractValidator);
        var renewalRes = await getVarHandler.Handle(new GetFormByVariantIdQuery(varRenewal.Id), CancellationToken.None);
        renewalRes.Succeeded.Should().BeTrue();
        renewalRes.Data!.Sections[0].Fields.First(f => f.FieldId == baseFieldId).Label.Should().Be("Renewing Licensee Name");
        renewalRes.Data.Sections[0].Fields.Should().Contain(f => f.FieldId == renewalExtraFieldId);
    }

    [Fact]
    public async Task UpdateForm_RespectsPropagateToCustomizedVariantsFlag()
    {
        using var context = CreateDbContext();
        var formRepo = new FormRepository(context);
        var variantRepo = new ServiceVariantRepository(context);
        var serviceRepo = new ServiceRepository(context);
        var contractValidator = new ContractFormValidator();

        var category = new ServiceCategory { Id = Guid.NewGuid(), Name = "Licensing", Code = "LIC", Type = ServiceCategoryType.License };
        var serviceId = Guid.NewGuid();
        var service = new Service { Id = serviceId, ServiceCategoryId = category.Id, ServiceCategory = category, Name = "Station License", Code = "NTC_1_11", Contract = "{}" };
        var varRenewal = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Type = ServiceVariantType.Renewal, Description = "Station License" };
        context.ServiceCategories.Add(category);
        context.Services.Add(service);
        context.ServiceVariants.Add(varRenewal);
        await context.SaveChangesAsync();

        var fieldId = Guid.NewGuid();
        var baseFormId = Guid.NewGuid();

        await formRepo.SaveFormStructureAsync(
            baseFormId, serviceId, "1.0", false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "station",
                    Title = "Station Info",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = fieldId, Label = "Call Sign", Type = "text", IsRequired = true, OrderIndex = 0 }
                    }
                }
            },
            "NTC 1-11", true, "NTC_1_11");

        // Customize Renewal with overridden label
        var saveVariantHandler = new SaveVariantFormCommandHandler(variantRepo, formRepo);
        await saveVariantHandler.Handle(new SaveVariantFormCommand(
            varRenewal.Id,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "station",
                    Title = "Station Info",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = fieldId, Label = "Existing RSL Call Sign", Type = "text", IsRequired = true, OrderIndex = 0 }
                    }
                }
            },
            "Renewal Form", "1.0", true), CancellationToken.None);

        var currentBase = await formRepo.GetByIdAsync(baseFormId);
        var currentRules = currentBase!.Sections.First().SectionFields.First().Field!.ValidationRules;

        var updateHandler = new UpdateFormCommandHandler(formRepo, contractValidator);
        var getVarHandler = new GetFormByVariantIdQueryHandler(variantRepo, formRepo, serviceRepo, contractValidator);

        // 1. Update Base Form with PropagateToCustomizedVariants = false -> Renewal keeps "Existing RSL Call Sign"
        await updateHandler.Handle(new UpdateFormCommand(
            baseFormId, serviceId, "1.0", false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "station",
                    Title = "Station Info",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = fieldId, Label = "Assigned Call Sign", Type = "text", IsRequired = true, OrderIndex = 0, ValidationRules = currentRules }
                    }
                }
            },
            "NTC 1-11", true, "NTC_1_11", null, null, PropagateToCustomizedVariants: false), CancellationToken.None);

        var varAfterKeep = await getVarHandler.Handle(new GetFormByVariantIdQuery(varRenewal.Id), CancellationToken.None);
        varAfterKeep.Data!.Sections[0].Fields[0].Label.Should().Be("Existing RSL Call Sign");

        // 2. Update Base Form with PropagateToCustomizedVariants = true -> Renewal adopts "Official Station Call Sign"
        await updateHandler.Handle(new UpdateFormCommand(
            baseFormId, serviceId, "1.0", false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "station",
                    Title = "Station Info",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = fieldId, Label = "Official Station Call Sign", Type = "text", IsRequired = true, OrderIndex = 0, ValidationRules = currentRules }
                    }
                }
            },
            "NTC 1-11", true, "NTC_1_11", null, null, PropagateToCustomizedVariants: true), CancellationToken.None);

        var varAfterPropagate = await getVarHandler.Handle(new GetFormByVariantIdQuery(varRenewal.Id), CancellationToken.None);
        varAfterPropagate.Data!.Sections[0].Fields[0].Label.Should().Be("Official Station Call Sign");
    }

    [Fact]
    public async Task DeletionProtection_BlocksDeletingInUseBaseFormSectionOrField_AllowsWhenUnused()
    {
        using var context = CreateDbContext();
        var formRepo = new FormRepository(context);
        var mockUow = new Mock<IUnitOfWork>();
        mockUow.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>())).ReturnsAsync(() => context.SaveChanges());

        var category = new ServiceCategory { Id = Guid.NewGuid(), Name = "Permits", Code = "PRM", Type = ServiceCategoryType.Permit };
        var serviceId = Guid.NewGuid();
        context.ServiceCategories.Add(category);
        context.Services.Add(new Service { Id = serviceId, ServiceCategoryId = category.Id, ServiceCategory = category, Name = "Permits", Code = "NTC_1_09", Contract = "{}" });
        context.ServiceVariants.Add(new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Type = ServiceVariantType.New, Description = "Permit to Purchase" });
        await context.SaveChangesAsync();

        var usedFieldId = Guid.NewGuid();
        var unusedFieldId = Guid.NewGuid();
        var baseFormId = Guid.NewGuid();

        await formRepo.SaveFormStructureAsync(
            baseFormId, serviceId, "1.0", false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "equipment",
                    Title = "Equipment Details",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = usedFieldId, Label = "Serial Number", Type = "text", IsRequired = true, OrderIndex = 0 },
                        new() { FieldId = unusedFieldId, Label = "Deprecated Legacy Code", Type = "text", IsRequired = false, OrderIndex = 1, VisibilityCondition = "{\"variants\":[\"__NONE__\"]}" }
                    }
                }
            },
            "NTC 1-09", true, "NTC_1_09");

        // 1. Deleting active Base Form used by Service Variants must still be blocked
        var deleteFormHandler = new DeleteFormCommandHandler(formRepo, mockUow.Object);
        var delFormRes = await deleteFormHandler.Handle(new DeleteFormCommand(baseFormId), CancellationToken.None);
        delFormRes.Succeeded.Should().BeFalse();
        delFormRes.Message.Should().Contain("Service Variant");

        // 2. Removing usedFieldId from Master ("All Sections & Fields") succeeds AND preserves usedFieldId on the connected variant!
        var variantId = context.ServiceVariants.First().Id;
        var updateHandler = new UpdateFormCommandHandler(formRepo);
        var removeFromMasterRes = await updateHandler.Handle(new UpdateFormCommand(
            baseFormId, serviceId, "1.0", false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "equipment",
                    Title = "Equipment Details",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = unusedFieldId, Label = "Deprecated Legacy Code", Type = "text", IsRequired = false, OrderIndex = 0, VisibilityCondition = "{\"variants\":[\"__NONE__\"]}" }
                    }
                }
            }), CancellationToken.None);

        removeFromMasterRes.Succeeded.Should().BeTrue();
        removeFromMasterRes.Data!.Sections[0].Fields.Should().ContainSingle(f => f.FieldId == unusedFieldId);

        // Connected service variant MUST still retain Serial Number (preserved via auto-materialization)!
        var variantRepo = new ServiceVariantRepository(context);
        var serviceRepo = new ServiceRepository(context);
        var getVarHandler = new GetFormByVariantIdQueryHandler(variantRepo, formRepo, serviceRepo, new ContractFormValidator());
        var variantRes = await getVarHandler.Handle(new GetFormByVariantIdQuery(variantId), CancellationToken.None);
        variantRes.Succeeded.Should().BeTrue();
        variantRes.Data!.Sections[0].Fields.Should().Contain(f => f.FieldId == usedFieldId);
    }

    [Fact]
    public async Task MasterFieldsRepository_EndToEndScenario_MatchesIndependentServiceAndMasterSpec()
    {
        using var context = CreateDbContext();
        var formRepo = new FormRepository(context);
        var variantRepo = new ServiceVariantRepository(context);
        var serviceRepo = new ServiceRepository(context);
        var contractValidator = new ContractFormValidator();
        var saveVariantHandler = new SaveVariantFormCommandHandler(variantRepo, formRepo);
        var updateHandler = new UpdateFormCommandHandler(formRepo, contractValidator);
        var getByIdHandler = new GetFormByIdQueryHandler(formRepo, contractValidator);
        var getVarHandler = new GetFormByVariantIdQueryHandler(variantRepo, formRepo, serviceRepo, contractValidator);

        var category = new ServiceCategory { Id = Guid.NewGuid(), Name = "Licensing", Code = "LIC", Type = ServiceCategoryType.License };
        var serviceId = Guid.NewGuid();
        var service = new Service { Id = serviceId, ServiceCategoryId = category.Id, ServiceCategory = category, Name = "NTC 1", Code = "NTC_1_SPEC", Contract = "{}" };
        var svc1 = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Type = ServiceVariantType.New, Description = "Service 1" };
        var svc2 = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Type = ServiceVariantType.Renewal, Description = "Service 2" };
        context.ServiceCategories.Add(category);
        context.Services.Add(service);
        context.ServiceVariants.AddRange(svc1, svc2);
        await context.SaveChangesAsync();

        // Initial setup: Master has 4 fields accessible to both Service 1 & Service 2
        var f1 = Guid.NewGuid();
        var f2 = Guid.NewGuid();
        var f3 = Guid.NewGuid();
        var f4 = Guid.NewGuid();
        var baseFormId = Guid.NewGuid();

        await formRepo.SaveFormStructureAsync(
            baseFormId, serviceId, "1.0", false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General Information",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = f1, FieldKey = "field_1", Label = "Field 1", Type = "text", IsRequired = true, OrderIndex = 0 },
                        new() { FieldId = f2, FieldKey = "field_2", Label = "Field 2", Type = "text", IsRequired = false, OrderIndex = 1 },
                        new() { FieldId = f3, FieldKey = "field_3", Label = "Field 3", Type = "text", IsRequired = false, OrderIndex = 2 },
                        new() { FieldId = f4, FieldKey = "field_4", Label = "Field 4", Type = "text", IsRequired = false, OrderIndex = 3 },
                    }
                }
            },
            "Form NTC 1", true, "NTC_1_SPEC");

        // Step 1: Service 1 removes f3 & f4 AND creates 2 new fields (s1NewA, s1NewB)
        var s1NewA = Guid.NewGuid();
        var s1NewB = Guid.NewGuid();
        var s1Save = await saveVariantHandler.Handle(new SaveVariantFormCommand(
            svc1.Id,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General Information",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = f1, FieldKey = "field_1", Label = "Field 1", Type = "text", IsRequired = true, OrderIndex = 0 },
                        new() { FieldId = f2, FieldKey = "field_2", Label = "Field 2", Type = "text", IsRequired = false, OrderIndex = 1 },
                        new() { FieldId = s1NewA, FieldKey = "svc1_new_a", Label = "Service 1 New A", Type = "text", IsRequired = false, OrderIndex = 2 },
                        new() { FieldId = s1NewB, FieldKey = "svc1_new_b", Label = "Service 1 New B", Type = "text", IsRequired = false, OrderIndex = 3 },
                    }
                }
            },
            "Service 1 Form", "1.0", true), CancellationToken.None);
        s1Save.Succeeded.Should().BeTrue();

        // Master now has 6 fields (f1..f4 + s1NewA + s1NewB); f3 & f4 were NOT deleted from Master!
        var masterAfterS1 = await getByIdHandler.Handle(new GetFormByIdQuery(baseFormId), CancellationToken.None);
        masterAfterS1.Data!.Sections[0].Fields.Should().HaveCount(6);

        // Service 2 does NOT automatically receive s1NewA / s1NewB; it still has its 4 initial fields
        var svc2Before = await getVarHandler.Handle(new GetFormByVariantIdQuery(svc2.Id), CancellationToken.None);
        svc2Before.Data!.Sections[0].Fields.Select(x => x.FieldId).Should().BeEquivalentTo(new[] { f1, f2, f3, f4 });

        // Step 2: Admin adds a brand-new Master-only field (masterPoolField with variants: ["__NONE__"])
        var masterPoolField = Guid.NewGuid();
        var currentMasterFields = masterAfterS1.Data.Sections[0].Fields.ToList();
        currentMasterFields.Add(new FormFieldDto
        {
            FieldId = masterPoolField,
            FieldKey = "master_pool_field",
            Label = "Master Pool Field",
            Type = "text",
            IsRequired = false,
            OrderIndex = currentMasterFields.Count,
            VisibilityCondition = "{\"variants\":[\"__NONE__\"]}"
        });
        var masterAddRes = await updateHandler.Handle(new UpdateFormCommand(
            baseFormId, serviceId, "1.0", false,
            new List<FormSectionDto>
            {
                new() { Key = "general", Title = "General Information", OrderIndex = 0, Fields = currentMasterFields }
            },
            "Form NTC 1", true, "NTC_1_SPEC"), CancellationToken.None);
        masterAddRes.Succeeded.Should().BeTrue();

        // Newly added Master field must NOT automatically appear in Service 1 OR Service 2!
        var svc1AfterMasterAdd = await getVarHandler.Handle(new GetFormByVariantIdQuery(svc1.Id), CancellationToken.None);
        var svc2AfterMasterAdd = await getVarHandler.Handle(new GetFormByVariantIdQuery(svc2.Id), CancellationToken.None);
        svc1AfterMasterAdd.Data!.Sections[0].Fields.Should().NotContain(f => f.FieldId == masterPoolField);
        svc2AfterMasterAdd.Data!.Sections[0].Fields.Should().NotContain(f => f.FieldId == masterPoolField);

        // Step 3: Service 1 restores previously removed field f3 AND manually adds masterPoolField (reusing canonical FieldId!)
        var s1RestoreRes = await saveVariantHandler.Handle(new SaveVariantFormCommand(
            svc1.Id,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General Information",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = f1, FieldKey = "field_1", Label = "Field 1", Type = "text", IsRequired = true, OrderIndex = 0 },
                        new() { FieldId = f2, FieldKey = "field_2", Label = "Field 2", Type = "text", IsRequired = false, OrderIndex = 1 },
                        new() { FieldId = f3, FieldKey = "field_3", Label = "Field 3", Type = "text", IsRequired = false, OrderIndex = 2 },
                        new() { FieldId = s1NewA, FieldKey = "svc1_new_a", Label = "Service 1 New A", Type = "text", IsRequired = false, OrderIndex = 3 },
                        new() { FieldId = s1NewB, FieldKey = "svc1_new_b", Label = "Service 1 New B", Type = "text", IsRequired = false, OrderIndex = 4 },
                        new() { FieldId = masterPoolField, FieldKey = "master_pool_field", Label = "Master Pool Field", Type = "text", IsRequired = false, OrderIndex = 5 },
                    }
                }
            },
            "Service 1 Form", "1.0", true), CancellationToken.None);
        s1RestoreRes.Succeeded.Should().BeTrue();
        // Service 2 STILL does not auto-receive masterPoolField!
        var svc2AfterS1Restore = await getVarHandler.Handle(new GetFormByVariantIdQuery(svc2.Id), CancellationToken.None);
        svc2AfterS1Restore.Data!.Sections[0].Fields.Should().NotContain(f => f.FieldId == masterPoolField);

        // Step 4: Admin deletes f2 from Master -> Master drops f2, BOTH Service 1 (customized) & Service 2 (non-customized) KEEP f2!
        var masterNow = await getByIdHandler.Handle(new GetFormByIdQuery(baseFormId), CancellationToken.None);
        var masterWithoutF2 = masterNow.Data!.Sections[0].Fields.Where(x => x.FieldId != f2).ToList();
        var delFromMasterRes = await updateHandler.Handle(new UpdateFormCommand(
            baseFormId, serviceId, "1.0", false,
            new List<FormSectionDto>
            {
                new() { Key = "general", Title = "General Information", OrderIndex = 0, Fields = masterWithoutF2 }
            },
            "Form NTC 1", true, "NTC_1_SPEC"), CancellationToken.None);
        delFromMasterRes.Succeeded.Should().BeTrue();

        var masterAfterDel = await getByIdHandler.Handle(new GetFormByIdQuery(baseFormId), CancellationToken.None);
        masterAfterDel.Data!.Sections[0].Fields.Should().NotContain(f => f.FieldId == f2);

        var svc1AfterMasterDel = await getVarHandler.Handle(new GetFormByVariantIdQuery(svc1.Id), CancellationToken.None);
        var svc2AfterMasterDel = await getVarHandler.Handle(new GetFormByVariantIdQuery(svc2.Id), CancellationToken.None);
        svc1AfterMasterDel.Data!.Sections[0].Fields.Should().Contain(f => f.FieldId == f2);
        svc2AfterMasterDel.Data!.Sections[0].Fields.Should().Contain(f => f.FieldId == f2);

        // Step 5: Service 1 later edits & saves its form (still containing f2) -> f2 MUST NOT be resurrected back into Master!
        var s1LaterSave = await saveVariantHandler.Handle(new SaveVariantFormCommand(
            svc1.Id,
            svc1AfterMasterDel.Data.Sections,
            "Service 1 Form", "1.0", true), CancellationToken.None);
        s1LaterSave.Succeeded.Should().BeTrue();

        var masterFinal = await getByIdHandler.Handle(new GetFormByIdQuery(baseFormId), CancellationToken.None);
        masterFinal.Data!.Sections[0].Fields.Should().NotContain(f => f.FieldId == f2, "saving a service that still uses a master-deleted field must not resurrect it into Master");
    }

    [Fact]
    public async Task SingleActiveInvariant_EnforcedAcrossBaseAndVariantVersions_AndPreventsDraftLeak()
    {
        using var context = CreateDbContext();
        var formRepo = new FormRepository(context);
        var mockUow = new Mock<IUnitOfWork>();
        mockUow.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>())).ReturnsAsync(() => context.SaveChanges());

        var serviceId = Guid.NewGuid();
        var variantId = Guid.NewGuid();
        context.Services.Add(new Service { Id = serviceId, Name = "Exam", Code = "NTC_1_01", Contract = "{}" });
        context.ServiceVariants.Add(new ServiceVariant { Id = variantId, ServiceId = serviceId, Type = ServiceVariantType.FirstTaker, Description = "Commercial Exam" });
        await context.SaveChangesAsync();

        var v1Id = Guid.NewGuid();
        await formRepo.SaveFormStructureAsync(v1Id, serviceId, "1.0", false, new List<FormSectionDto>(), "Exam v1", true, "NTC_1_01");

        // Duplicate v1.0 -> v2.0 Draft (newer LastModifiedAt!)
        var dupHandler = new DuplicateFormCommandHandler(formRepo, mockUow.Object);
        var dupRes = await dupHandler.Handle(new DuplicateFormCommand(v1Id, "2.0"), CancellationToken.None);
        dupRes.Succeeded.Should().BeTrue();
        var v2Id = dupRes.Data!.FormId;

        // Modify v2.0 Draft so its LastModifiedAt is strictly newer than v1.0
        await formRepo.SaveFormStructureAsync(v2Id, serviceId, "2.0", false, new List<FormSectionDto>(), "Exam v2 Draft", false, "NTC_1_01");

        // Client lookup MUST still return v1.0 (Active), NEVER v2.0 (Draft)!
        var clientForm = await formRepo.GetFormByServiceIdAsync(serviceId);
        clientForm.Should().NotBeNull();
        clientForm!.Id.Should().Be(v1Id);
        clientForm.Version.Should().Be("1.0");

        // Activate v2.0 -> v2.0 becomes Active AND v1.0 is atomically deactivated
        var activateHandler = new ActivateFormCommandHandler(formRepo);
        var actRes = await activateHandler.Handle(new ActivateFormCommand(v2Id), CancellationToken.None);
        actRes.Succeeded.Should().BeTrue();

        var allBaseForms = await context.Forms.Where(f => f.ServiceId == serviceId && f.ServiceVariantId == null).ToListAsync();
        allBaseForms.Count(f => f.IsActive).Should().Be(1, "only one Base Form version may ever be active");
        allBaseForms.Single(f => f.IsActive).Id.Should().Be(v2Id);

        // Variant forms: create two variant versions and verify SetVariantFormActiveAsync enforces strictly 1 active
        var varV1 = Guid.NewGuid();
        var varV2 = Guid.NewGuid();
        await formRepo.SaveFormStructureAsync(varV1, serviceId, "1.0", false, new List<FormSectionDto>(), "Var v1", true, $"var_{variantId}", variantId, v2Id);
        await formRepo.SaveFormStructureAsync(varV2, serviceId, "2.0", false, new List<FormSectionDto>(), "Var v2", false, $"var_{variantId}", variantId, v2Id);

        await formRepo.SetVariantFormActiveAsync(variantId, true);
        var allVarForms = await context.Forms.Where(f => f.ServiceVariantId == variantId).ToListAsync();
        allVarForms.Count(f => f.IsActive).Should().Be(1, "only one Service Variant form version may ever be active");
    }

    [Fact]
    public async Task DedicatedSummariesAndWorkspaceQueries_ReturnScopedLightweightPayloads()
    {
        using var context = CreateDbContext();
        var formRepo = new FormRepository(context);

        var category = new ServiceCategory { Id = Guid.NewGuid(), Name = "Permits", Code = "PRM", Type = ServiceCategoryType.Permit };
        var targetServiceId = Guid.NewGuid();
        var unrelatedServiceId = Guid.NewGuid();

        var targetService = new Service { Id = targetServiceId, ServiceCategoryId = category.Id, ServiceCategory = category, Name = "Amateur Permits", Code = "NTC_1_09", Contract = "{\"requiredSections\":[{\"key\":\"applicant\",\"required\":true}]}" };
        var unrelatedService = new Service { Id = unrelatedServiceId, ServiceCategoryId = category.Id, ServiceCategory = category, Name = "Maritime Licenses", Code = "NTC_1_04", Contract = "{}" };

        var targetVar1 = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = targetServiceId, Type = ServiceVariantType.New, Description = "Permit to Purchase" };
        var targetVar2 = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = targetServiceId, Type = ServiceVariantType.Renewal, Description = "Permit to Possess" };
        var unrelatedVar = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = unrelatedServiceId, Type = ServiceVariantType.New, Description = "Ship Station" };

        context.ServiceCategories.Add(category);
        context.Services.AddRange(targetService, unrelatedService);
        context.ServiceVariants.AddRange(targetVar1, targetVar2, unrelatedVar);
        await context.SaveChangesAsync();

        var baseFormId = Guid.NewGuid();
        await formRepo.SaveFormStructureAsync(
            baseFormId, targetServiceId, "1.0", false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "applicant",
                    Title = "Applicant Details",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = Guid.NewGuid(), Label = "Full Name", Type = "text", IsRequired = true, OrderIndex = 0 }
                    }
                }
            },
            "NTC 1-09: Amateur Permits", true, "NTC_1_09");

        // 1. Lightweight Summaries Endpoint
        var summariesHandler = new GetFormSummariesQueryHandler(formRepo);
        var summariesRes = await summariesHandler.Handle(new GetFormSummariesQuery(PageNumber: 1, PageSize: 10), CancellationToken.None);
        summariesRes.Data.Should().HaveCount(1);
        summariesRes.Data[0].FormId.Should().Be(baseFormId);
        summariesRes.Data[0].LinkedVariantsCount.Should().Be(2);
        summariesRes.Data[0].AvailableVersions.Should().ContainSingle(v => v.FieldsCount == 1 && v.SectionsCount == 1);

        // 2. Lightweight On-Demand Filter Options Endpoint
        var filterHandler = new GetFormFilterOptionsQueryHandler(formRepo);
        var filterRes = await filterHandler.Handle(new GetFormFilterOptionsQuery(), CancellationToken.None);
        filterRes.Succeeded.Should().BeTrue();
        filterRes.Data!.Categories.Should().ContainSingle(c => c.Id == category.Id);
        filterRes.Data.Services.Should().HaveCount(2);

        // 3. Scoped Workspace Bootstrap Endpoint -> returns ONLY targetService's 2 variants (never unrelatedService's variants!)
        var workspaceHandler = new GetFormWorkspaceQueryHandler(formRepo);
        var wsRes = await workspaceHandler.Handle(new GetFormWorkspaceQuery(baseFormId), CancellationToken.None);
        wsRes.Succeeded.Should().BeTrue();
        wsRes.Data!.Form.FormId.Should().Be(baseFormId);
        wsRes.Data.Form.Sections[0].Required.Should().BeTrue();
        wsRes.Data.LinkedServices.Should().ContainSingle(s => s.Id == targetServiceId);
        wsRes.Data.ServiceVariants.Should().HaveCount(2);
        wsRes.Data.ServiceVariants.Select(v => v.Id).Should().NotContain(unrelatedVar.Id);
    }

    [Fact]
    public async Task PerServiceVariantVersioning_SupportsDraftCreationIsolationAndSingleActiveActivation()
    {
        using var context = CreateDbContext();
        var formRepo = new FormRepository(context);
        var variantRepo = new ServiceVariantRepository(context);
        var serviceRepo = new ServiceRepository(context);
        var contractValidator = new ContractFormValidator();

        var category = new ServiceCategory { Id = Guid.NewGuid(), Name = "Licensing", Code = "LIC", Type = ServiceCategoryType.License };
        var serviceId = Guid.NewGuid();
        var service = new Service { Id = serviceId, ServiceCategoryId = category.Id, ServiceCategory = category, Name = "Commercial ROC", Code = "NTC_1_02", Contract = "{}" };
        var varNew = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Type = ServiceVariantType.New, Description = "Commercial ROC" };
        var varRenewal = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Type = ServiceVariantType.Renewal, Description = "Commercial ROC" };

        context.ServiceCategories.Add(category);
        context.Services.Add(service);
        context.ServiceVariants.AddRange(varNew, varRenewal);
        await context.SaveChangesAsync();

        var baseFieldId = Guid.NewGuid();
        var newOnlyFieldId = Guid.NewGuid();
        var baseFormId = Guid.NewGuid();

        await formRepo.SaveFormStructureAsync(
            baseFormId, serviceId, "1.0", false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General Info",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = baseFieldId, Label = "Applicant Name", Type = "text", IsRequired = true, OrderIndex = 0 },
                        new() { FieldId = newOnlyFieldId, Label = "Initial Training School", Type = "text", IsRequired = true, OrderIndex = 1, VisibilityCondition = "{\"variants\":[\"Commercial ROC (New)\"]}" }
                    }
                }
            },
            "NTC 1-02", true, "NTC_1_02");

        // 1. Clicking Renewal Variant loads ONLY Renewal's needed fields (excludes Initial Training School!)
        var getVarHandler = new GetFormByVariantIdQueryHandler(variantRepo, formRepo, serviceRepo, contractValidator);
        var initialRenewal = await getVarHandler.Handle(new GetFormByVariantIdQuery(varRenewal.Id), CancellationToken.None);
        initialRenewal.Succeeded.Should().BeTrue();
        initialRenewal.Data!.IsCustomized.Should().BeFalse();
        initialRenewal.Data.Sections[0].Fields.Should().ContainSingle(f => f.FieldId == baseFieldId);

        // 2. Create a v2.0 Draft specifically for Renewal Variant -> v1.0 stays Live, v2.0 starts as Draft!
        var draftExtraFieldId = Guid.NewGuid();
        var saveVarHandler = new SaveVariantFormCommandHandler(variantRepo, formRepo);
        var createDraftRes = await saveVarHandler.Handle(new SaveVariantFormCommand(
            varRenewal.Id,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General Info",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = baseFieldId, Label = "Draft v2 Renewal Name", Type = "text", IsRequired = true, OrderIndex = 0 },
                        new() { FieldId = draftExtraFieldId, Label = "Draft v2 Medical Certificate No.", Type = "text", IsRequired = true, OrderIndex = 1 }
                    }
                }
            },
            "Commercial ROC Renewal Form",
            "2.0",
            IsActive: false,
            FormId: null,
            CreateNewVersion: true), CancellationToken.None);

        createDraftRes.Succeeded.Should().BeTrue();
        var v2DraftId = createDraftRes.Data!.FormId;
        createDraftRes.Data.IsActive.Should().BeFalse();
        createDraftRes.Data.AvailableVersions.Should().HaveCount(2);
        createDraftRes.Data.AvailableVersions.Count(v => v.IsActive).Should().Be(1, "strictly one version of Renewal Variant is active");

        // 3. While v2.0 is Draft: Live Renewal Variant (v1.0) AND Base Form ("All Sections") remain untouched!
        var liveRenewalCheck = await getVarHandler.Handle(new GetFormByVariantIdQuery(varRenewal.Id), CancellationToken.None);
        liveRenewalCheck.Data!.Version.Should().Be("1.0");
        liveRenewalCheck.Data.Sections[0].Fields.First(f => f.FieldId == baseFieldId).Label.Should().Be("Applicant Name");
        liveRenewalCheck.Data.Sections[0].Fields.Should().NotContain(f => f.FieldId == draftExtraFieldId);

        var getBaseHandler = new GetFormByIdQueryHandler(formRepo, contractValidator);
        var baseBeforeActivate = await getBaseHandler.Handle(new GetFormByIdQuery(baseFormId), CancellationToken.None);
        baseBeforeActivate.Data!.Sections[0].Fields.Should().NotContain(f => f.FieldId == draftExtraFieldId);

        // 4. Activate Renewal v2.0 -> v2.0 becomes sole Active version for Renewal AND syncs new field into All Sections!
        var activateHandler = new ActivateFormCommandHandler(formRepo, contractValidator);
        var actRes = await activateHandler.Handle(new ActivateFormCommand(v2DraftId), CancellationToken.None);
        actRes.Succeeded.Should().BeTrue();
        actRes.Data!.IsActive.Should().BeTrue();
        actRes.Data.AvailableVersions.Count(v => v.IsActive).Should().Be(1);

        var liveRenewalAfter = await getVarHandler.Handle(new GetFormByVariantIdQuery(varRenewal.Id), CancellationToken.None);
        liveRenewalAfter.Data!.FormId.Should().Be(v2DraftId);
        liveRenewalAfter.Data.Version.Should().Be("2.0");
        liveRenewalAfter.Data.Sections[0].Fields.First(f => f.FieldId == baseFieldId).Label.Should().Be("Draft v2 Renewal Name");
        liveRenewalAfter.Data.Sections[0].Fields.Should().Contain(f => f.FieldId == draftExtraFieldId);

        var baseAfterActivate = await getBaseHandler.Handle(new GetFormByIdQuery(baseFormId), CancellationToken.None);
        baseAfterActivate.Data!.Sections[0].Fields.Should().Contain(f => f.FieldId == draftExtraFieldId);
    }

    [Fact]
    public async Task RevertVariantForm_RestoresAllBaseFormFields_AcrossCanonicalLinkedServices_AndDeduplicatesRepetitiveFields()
    {
        using var context = CreateDbContext();
        var formRepo = new FormRepository(context);
        var variantRepo = new ServiceVariantRepository(context);
        var serviceRepo = new ServiceRepository(context);
        var contractValidator = new ContractFormValidator();

        var category = new ServiceCategory { Id = Guid.NewGuid(), Name = "Permits", Code = "PRM", Type = ServiceCategoryType.Permit };
        var canonical109ServiceId = Guid.Parse("50000000-0000-0000-0000-000000000009");
        var aeroPermitServiceId = Guid.Parse("50000000-0000-0000-0000-000000000060");

        var svc109 = new Service { Id = canonical109ServiceId, ServiceCategoryId = category.Id, ServiceCategory = category, Name = "Permits in the Amateur Service", Code = "NTC_1_09", Contract = "{}" };
        var svcAero = new Service { Id = aeroPermitServiceId, ServiceCategoryId = category.Id, ServiceCategory = category, Name = "Permits in the Aeronautical Service", Code = "NTC_AERO_PERMITS", Contract = "{}" };
        var varAeroPurchase = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = aeroPermitServiceId, Type = ServiceVariantType.NA, Description = "Aeronautical Station Permit to Purchase" };

        context.ServiceCategories.Add(category);
        context.Services.AddRange(svc109, svcAero);
        context.ServiceVariants.Add(varAeroPurchase);
        await context.SaveChangesAsync();

        var fieldCallSign = Guid.Parse("fd000000-0000-0000-0000-000000000028");
        var fieldFreq = Guid.Parse("fd000000-0000-0000-0000-000000000103");
        var fieldDealer = Guid.Parse("fd000000-0000-0000-0000-000000000120");
        var baseFormId = Guid.Parse("fb200000-0000-0000-0000-000000000001");

        await formRepo.SaveFormStructureAsync(
            baseFormId,
            canonical109ServiceId,
            "1.0",
            false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "stationEquipment",
                    Title = "Particulars of Station & Equipment",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = fieldCallSign, Label = "Call Sign", Type = "text", IsRequired = false, OrderIndex = 0 },
                        new() { FieldId = fieldFreq, Label = "Frequency(ies)", Type = "text", IsRequired = true, OrderIndex = 1 },
                        // Simulate a repetitive field with a different random GUID but identical Label & Type in the same section
                        new() { FieldId = Guid.NewGuid(), Label = "Frequency(ies)", Type = "text", IsRequired = true, OrderIndex = 2 }
                    }
                },
                new()
                {
                    Key = "supplierDealer",
                    Title = "Supplier / Dealer / Source",
                    OrderIndex = 1,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = fieldDealer, Label = "Name of Dealer", Type = "text", IsRequired = true, OrderIndex = 0 }
                    }
                }
            },
            "NTC 1-09: Permits",
            true,
            "NTC_1_09");

        // 1. Customize Aeronautical Permit to Purchase (remove Supplier/Dealer section and Frequency field, add a custom Aero field)
        var customAeroFieldId = Guid.NewGuid();
        var saveVarHandler = new SaveVariantFormCommandHandler(variantRepo, formRepo);
        var saveRes = await saveVarHandler.Handle(new SaveVariantFormCommand(
            varAeroPurchase.Id,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "stationEquipment",
                    Title = "Particulars of Station & Equipment",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = fieldCallSign, Label = "Aeronautical Call Sign", Type = "text", IsRequired = true, OrderIndex = 0 },
                        new() { FieldId = customAeroFieldId, Label = "CAAP Airworthiness Reference", Type = "text", IsRequired = true, OrderIndex = 1 }
                    }
                }
            },
            "Aeronautical Purchase Form",
            "1.0",
            true), CancellationToken.None);

        saveRes.Succeeded.Should().BeTrue();

        // 2. Now Reset / Revert Aeronautical Permit to Purchase back to Base Form!
        var reverted = await formRepo.RevertVariantFormAsync(varAeroPurchase.Id, CancellationToken.None);
        reverted.Should().BeTrue();

        // 3. Loading the variant form MUST return the clean Base Form with ALL Base Form sections & fields restored,
        //    original Base Form labels restored, custom variant-only field excluded, and repetitive fields deduplicated!
        var getVarHandler = new GetFormByVariantIdQueryHandler(variantRepo, formRepo, serviceRepo, contractValidator);
        var afterResetRes = await getVarHandler.Handle(new GetFormByVariantIdQuery(varAeroPurchase.Id), CancellationToken.None);

        afterResetRes.Succeeded.Should().BeTrue();
        afterResetRes.Data!.IsCustomized.Should().BeFalse();
        afterResetRes.Data.Sections.Should().HaveCount(2, "both Base Form sections must be restored after reset");
        afterResetRes.Data.Sections[0].Fields.Should().HaveCount(2, "repetitive Frequency(ies) field must be deduplicated and custom variant field hidden");
        afterResetRes.Data.Sections[0].Fields.Select(f => f.FieldId).Should().ContainInOrder(fieldCallSign, fieldFreq);
        afterResetRes.Data.Sections[0].Fields.First(f => f.FieldId == fieldCallSign).Label.Should().Be("Call Sign");
        afterResetRes.Data.Sections[1].Fields.Should().ContainSingle(f => f.FieldId == fieldDealer);
    }

    [Fact]
    public async Task SaveVariantForm_MultipleAddedRepeatersWithSameDefaultLabel_AllSyncToBaseFormAndSurviveSubsequentBaseSave()
    {
        using var context = CreateDbContext();
        var formRepo = new FormRepository(context);
        var variantRepo = new ServiceVariantRepository(context);
        var contractValidator = new ContractFormValidator();

        var category = new ServiceCategory { Id = Guid.NewGuid(), Name = "Licensing", Code = "LIC", Type = ServiceCategoryType.License };
        var serviceId = Guid.NewGuid();
        var service = new Service { Id = serviceId, ServiceCategoryId = category.Id, ServiceCategory = category, Name = "Radio Station License", Code = "NTC_1_11", Contract = "{}" };
        var varNew = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Type = ServiceVariantType.New, Description = "Radio Station License" };
        context.ServiceCategories.Add(category);
        context.Services.Add(service);
        context.ServiceVariants.Add(varNew);
        await context.SaveChangesAsync();

        var baseFormId = Guid.NewGuid();
        var parentDropdownId = Guid.NewGuid();

        await formRepo.SaveFormStructureAsync(
            baseFormId, serviceId, "1.0", false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "equipment",
                    Title = "Equipment",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new()
                        {
                            FieldId = parentDropdownId,
                            Label = "Equipment Mode",
                            Type = "select",
                            OrderIndex = 0,
                            ValidationRules = "{\"options\":[{\"id\":\"o1\",\"label\":\"Radio\",\"value\":\"Radio\"},{\"id\":\"o2\",\"label\":\"Antenna\",\"value\":\"Antenna\"}]}"
                        }
                    }
                }
            },
            "NTC 1-11", true, "NTC_1_11");

        // In Service Variant, admin adds TWO Repeater Tables with the same default label, linked to Option 1 and Option 2
        var rep1Id = Guid.NewGuid();
        var rep2Id = Guid.NewGuid();
        var vis1 = $"{{\"fieldDependencies\":[{{\"fieldId\":\"{parentDropdownId}\",\"operator\":\"equals\",\"value\":\"Radio\"}}]}}";
        var vis2 = $"{{\"fieldDependencies\":[{{\"fieldId\":\"{parentDropdownId}\",\"operator\":\"equals\",\"value\":\"Antenna\"}}]}}";

        var saveVariantHandler = new SaveVariantFormCommandHandler(variantRepo, formRepo);
        var saveVarRes = await saveVariantHandler.Handle(new SaveVariantFormCommand(
            varNew.Id,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "equipment",
                    Title = "Equipment",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = parentDropdownId, Label = "Equipment Mode", Type = "select", OrderIndex = 0 },
                        new()
                        {
                            FieldId = rep1Id,
                            Label = "Equipment Inventory / Specifications",
                            Type = "repeater",
                            OrderIndex = 1,
                            VisibilityCondition = vis1,
                            ValidationRules = $"{{\"repeaterColumns\":[{{\"key\":\"make\",\"label\":\"Make\",\"type\":\"text\"}}],\"condition\":{vis1}}}"
                        },
                        new()
                        {
                            FieldId = rep2Id,
                            Label = "Equipment Inventory / Specifications",
                            Type = "repeater",
                            OrderIndex = 2,
                            VisibilityCondition = vis2,
                            ValidationRules = $"{{\"repeaterColumns\":[{{\"key\":\"gain\",\"label\":\"Gain\",\"type\":\"text\"}}],\"condition\":{vis2}}}"
                        }
                    }
                }
            },
            "Radio Station License (New) Form",
            "1.0",
            true), CancellationToken.None);

        saveVarRes.Succeeded.Should().BeTrue();

        // Both repeaters MUST have synced to Base Form ("All Sections & Fields")
        var getByIdHandler = new GetFormByIdQueryHandler(formRepo, contractValidator);
        var baseRes = await getByIdHandler.Handle(new GetFormByIdQuery(baseFormId), CancellationToken.None);
        var baseFields = baseRes.Data!.Sections.SelectMany(s => s.Fields).ToList();
        baseFields.Select(f => f.FieldId).Should().Contain(new[] { parentDropdownId, rep1Id, rep2Id });

        // Subsequent Base Form save must preserve BOTH repeaters in Base Form AND Variant Form
        var updateHandler = new UpdateFormCommandHandler(formRepo, contractValidator);
        var baseUpdateRes = await updateHandler.Handle(new UpdateFormCommand(
            baseFormId, serviceId, "1.0", false, baseRes.Data.Sections,
            "NTC 1-11", true, "NTC_1_11", null, null, PropagateToCustomizedVariants: false), CancellationToken.None);

        baseUpdateRes.Succeeded.Should().BeTrue();
        baseUpdateRes.Data!.Sections.SelectMany(s => s.Fields).Select(f => f.FieldId)
            .Should().Contain(new[] { parentDropdownId, rep1Id, rep2Id });

        var reloadedVariant = await formRepo.GetActiveVariantFormAsync(varNew.Id, CancellationToken.None);
        reloadedVariant!.Sections.SelectMany(s => s.SectionFields).Select(sf => sf.FieldId)
            .Should().Contain(new[] { parentDropdownId, rep1Id, rep2Id });
    }

    [Fact]
    public async Task PermitNumber_RemovedInVariant2_StaysRemovedAfterSharedPropagation_AndCanBeRestoredWithSameFieldKey()
    {
        using var context = CreateDbContext();
        var formRepo = new FormRepository(context);
        var variantRepo = new ServiceVariantRepository(context);
        var serviceRepo = new ServiceRepository(context);
        var contractValidator = new ContractFormValidator();

        var category = new ServiceCategory { Id = Guid.NewGuid(), Name = "Permits", Code = "PRM", Type = ServiceCategoryType.Permit };
        var serviceId = Guid.NewGuid();
        var service = new Service { Id = serviceId, ServiceCategoryId = category.Id, ServiceCategory = category, Name = "Radio Permit", Code = "NTC_PERMIT", Contract = "{}" };
        var var1 = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Type = ServiceVariantType.New, Description = "Radio Permit" };
        var var2 = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Type = ServiceVariantType.Renewal, Description = "Radio Permit" };
        var var3 = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Type = ServiceVariantType.Modification, Description = "Radio Permit" };

        context.ServiceCategories.Add(category);
        context.Services.Add(service);
        context.ServiceVariants.AddRange(var1, var2, var3);
        await context.SaveChangesAsync();

        var applicantNameId = Guid.NewGuid();
        var permitNumberId = Guid.NewGuid();
        var baseFormId = Guid.NewGuid();

        await formRepo.SaveFormStructureAsync(
            baseFormId, serviceId, "1.0", false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General Information",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = applicantNameId, FieldKey = "applicant_name", Label = "Applicant Name", Type = "text", IsRequired = true, OrderIndex = 0 },
                        new() { FieldId = permitNumberId, FieldKey = "permit_number", Label = "Permit Number", Type = "text", IsRequired = true, OrderIndex = 1 }
                    }
                }
            },
            "Radio Permit Form", true, "NTC_PERMIT");

        var saveVariantHandler = new SaveVariantFormCommandHandler(variantRepo, formRepo);
        var getVarHandler = new GetFormByVariantIdQueryHandler(variantRepo, formRepo, serviceRepo, contractValidator);
        var getByIdHandler = new GetFormByIdQueryHandler(formRepo, contractValidator);

        // Customize Variant 3 so it has its own active variant form containing Permit Number
        var v3Initial = await saveVariantHandler.Handle(new SaveVariantFormCommand(
            var3.Id,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General Information",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = applicantNameId, FieldKey = "applicant_name", Label = "Applicant Name", Type = "text", IsRequired = true, OrderIndex = 0 },
                        new() { FieldId = permitNumberId, FieldKey = "permit_number", Label = "Permit Number", Type = "text", IsRequired = true, OrderIndex = 1 }
                    }
                }
            },
            "Radio Permit (Modification) Form", "1.0", true), CancellationToken.None);
        v3Initial.Succeeded.Should().BeTrue();

        // Step 1: Variant 2 deletes Permit Number -> removed in Variant 2, kept in Variant 1, Variant 3, and Master
        var v2RemoveRes = await saveVariantHandler.Handle(new SaveVariantFormCommand(
            var2.Id,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General Information",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = applicantNameId, FieldKey = "applicant_name", Label = "Applicant Name", Type = "text", IsRequired = true, OrderIndex = 0 }
                    }
                }
            },
            "Radio Permit (Renewal) Form", "1.0", true), CancellationToken.None);
        v2RemoveRes.Succeeded.Should().BeTrue();

        var v2AfterRemove = await getVarHandler.Handle(new GetFormByVariantIdQuery(var2.Id), CancellationToken.None);
        v2AfterRemove.Data!.Sections[0].Fields.Should().NotContain(f => f.FieldId == permitNumberId);

        var masterAfterV2Remove = await getByIdHandler.Handle(new GetFormByIdQuery(baseFormId), CancellationToken.None);
        var masterPermitField = masterAfterV2Remove.Data!.Sections[0].Fields.Single(f => f.FieldId == permitNumberId);
        masterPermitField.VisibilityCondition.Should().Contain("excludedVariants");

        // Step 2: Variant 1 edits Permit Number locally (PropagateToAllVariants = false) -> isolated to Variant 1 only
        var v1LocalEdit = await saveVariantHandler.Handle(new SaveVariantFormCommand(
            var1.Id,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General Information",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = applicantNameId, FieldKey = "applicant_name", Label = "Applicant Name", Type = "text", IsRequired = true, OrderIndex = 0 },
                        new() { FieldId = permitNumberId, FieldKey = "permit_number", Label = "V1 Local Permit No.", Type = "text", IsRequired = true, OrderIndex = 1 }
                    }
                }
            },
            "Radio Permit (New) Form", "1.0", true, null, false, PropagateToAllVariants: false), CancellationToken.None);
        v1LocalEdit.Succeeded.Should().BeTrue();

        var v1LoadedLocal = await getVarHandler.Handle(new GetFormByVariantIdQuery(var1.Id), CancellationToken.None);
        v1LoadedLocal.Data!.Sections[0].Fields.Single(f => f.FieldId == permitNumberId).Label.Should().Be("V1 Local Permit No.");

        var v3AfterV1Local = await getVarHandler.Handle(new GetFormByVariantIdQuery(var3.Id), CancellationToken.None);
        v3AfterV1Local.Data!.Sections[0].Fields.Single(f => f.FieldId == permitNumberId).Label.Should().Be("Permit Number");

        // Step 3: Variant 1 edits Permit Number with PropagateToAllVariants = true -> updates Master, V1, and V3,
        // while Variant 2 MUST STILL NOT HAVE Permit Number!
        var v1PropagateEdit = await saveVariantHandler.Handle(new SaveVariantFormCommand(
            var1.Id,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General Information",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = applicantNameId, FieldKey = "applicant_name", Label = "Applicant Name", Type = "text", IsRequired = true, OrderIndex = 0 },
                        new() { FieldId = permitNumberId, FieldKey = "permit_number", Label = "Official Permit Number", Type = "text", IsRequired = false, OrderIndex = 1 }
                    }
                }
            },
            "Radio Permit (New) Form", "1.0", true, null, false, PropagateToAllVariants: true), CancellationToken.None);
        v1PropagateEdit.Succeeded.Should().BeTrue();

        var masterAfterPropagate = await getByIdHandler.Handle(new GetFormByIdQuery(baseFormId), CancellationToken.None);
        var masterPermitAfter = masterAfterPropagate.Data!.Sections[0].Fields.Single(f => f.FieldId == permitNumberId);
        masterPermitAfter.Label.Should().Be("Official Permit Number");
        masterPermitAfter.IsRequired.Should().BeFalse();
        masterPermitAfter.FieldKey.Should().Be("permit_number");

        var v3AfterPropagate = await getVarHandler.Handle(new GetFormByVariantIdQuery(var3.Id), CancellationToken.None);
        var v3PermitAfter = v3AfterPropagate.Data!.Sections[0].Fields.Single(f => f.FieldId == permitNumberId);
        v3PermitAfter.Label.Should().Be("Official Permit Number");
        v3PermitAfter.IsRequired.Should().BeFalse();

        var v2AfterPropagate = await getVarHandler.Handle(new GetFormByVariantIdQuery(var2.Id), CancellationToken.None);
        v2AfterPropagate.Data!.Sections[0].Fields.Should().NotContain(
            f => f.FieldId == permitNumberId,
            "propagating shared field edits must never re-add a field into a variant that removed it");

        // Step 4: Admin restores Permit Number back to Variant 2 -> same FieldId and FieldKey persist!
        var v2RestoreRes = await saveVariantHandler.Handle(new SaveVariantFormCommand(
            var2.Id,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General Information",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = applicantNameId, FieldKey = "applicant_name", Label = "Applicant Name", Type = "text", IsRequired = true, OrderIndex = 0 },
                        new() { FieldId = permitNumberId, FieldKey = "permit_number", Label = "Official Permit Number", Type = "text", IsRequired = false, OrderIndex = 1 }
                    }
                }
            },
            "Radio Permit (Renewal) Form", "1.0", true), CancellationToken.None);
        v2RestoreRes.Succeeded.Should().BeTrue();

        var v2Restored = await getVarHandler.Handle(new GetFormByVariantIdQuery(var2.Id), CancellationToken.None);
        var v2PermitRestored = v2Restored.Data!.Sections[0].Fields.Single(f => f.FieldId == permitNumberId);
        v2PermitRestored.FieldKey.Should().Be("permit_number");
        v2PermitRestored.Label.Should().Be("Official Permit Number");
    }

    [Fact]
    public async Task Ntc121_IdenticallyNamedVariantsAcrossServices_AreCompletelyIsolated_OnEditDeleteAndRestore()
    {
        using var context = CreateDbContext();
        var formRepo = new FormRepository(context);
        var variantRepo = new ServiceVariantRepository(context);
        var serviceRepo = new ServiceRepository(context);
        var contractValidator = new ContractFormValidator();

        var catCert = new ServiceCategory { Id = Guid.NewGuid(), Name = "Certificates", Code = "CERT", Type = ServiceCategoryType.Certificate };
        var catPerm = new ServiceCategory { Id = Guid.NewGuid(), Name = "Permits", Code = "PRM", Type = ServiceCategoryType.Permit };
        var catLic = new ServiceCategory { Id = Guid.NewGuid(), Name = "Licenses", Code = "LIC", Type = ServiceCategoryType.License };

        // Use the actual canonical NTC 1-21 service IDs from FormRepository.ServiceToCanonicalServiceMap
        var svcCertCopyId = Guid.Parse("50000000-0000-0000-0000-000000000021");
        var svcPermCopyId = Guid.Parse("50000000-0000-0000-0000-000000000066");
        var svcLicCopyId = Guid.Parse("50000000-0000-0000-0000-000000000076");

        var svcCert = new Service { Id = svcCertCopyId, ServiceCategoryId = catCert.Id, ServiceCategory = catCert, Name = "COPY OF CERTIFICATES", Code = "NTC_1_21", Contract = "{}" };
        var svcPerm = new Service { Id = svcPermCopyId, ServiceCategoryId = catPerm.Id, ServiceCategory = catPerm, Name = "COPY OF PERMITS", Code = "NTC_COPY_PERMITS", Contract = "{}" };
        var svcLic = new Service { Id = svcLicCopyId, ServiceCategoryId = catLic.Id, ServiceCategory = catLic, Name = "COPY OF LICENSES", Code = "NTC_COPY_LICENSES", Contract = "{}" };

        // All 3 services have IDENTICAL Description="Certified True Copy" and Type=NA!
        var varCertTrueCopy = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = svcCertCopyId, Service = svcCert, Type = ServiceVariantType.NA, Description = "Certified True Copy" };
        var varPermTrueCopy = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = svcPermCopyId, Service = svcPerm, Type = ServiceVariantType.NA, Description = "Certified True Copy" };
        var varLicTrueCopy = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = svcLicCopyId, Service = svcLic, Type = ServiceVariantType.NA, Description = "Certified True Copy" };

        context.ServiceCategories.AddRange(catCert, catPerm, catLic);
        context.Services.AddRange(svcCert, svcPerm, svcLic);
        context.ServiceVariants.AddRange(varCertTrueCopy, varPermTrueCopy, varLicTrueCopy);
        await context.SaveChangesAsync();

        var docNoFieldId = Guid.NewGuid();
        var circumstancesFieldId = Guid.NewGuid();
        var baseFormId = Guid.NewGuid();

        await formRepo.SaveFormStructureAsync(
            baseFormId, svcCertCopyId, "1.0", false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "Document Details",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = docNoFieldId, FieldKey = "document_no", Label = "Permit / License / Certificate No.", Type = "text", IsRequired = true, OrderIndex = 0 },
                        new() { FieldId = circumstancesFieldId, FieldKey = "circumstances", Label = "Circumstances", Type = "textarea", IsRequired = true, OrderIndex = 1 }
                    }
                }
            },
            "NTC 1-21: Certified True Copy / Duplicate Copy", true, "NTC_1_21");

        var saveVariantHandler = new SaveVariantFormCommandHandler(variantRepo, formRepo);
        var getVarHandler = new GetFormByVariantIdQueryHandler(variantRepo, formRepo, serviceRepo, contractValidator);

        // 1. Edit License (VarLicTrueCopy): rename docNo -> "License Number", remove circumstances, add License-only field
        var licenseOnlyFieldId = Guid.NewGuid();
        var licSaveRes = await saveVariantHandler.Handle(new SaveVariantFormCommand(
            varLicTrueCopy.Id,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "Document Details",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = docNoFieldId, FieldKey = "document_no", Label = "License Number", Type = "text", IsRequired = false, OrderIndex = 0 },
                        new() { FieldId = licenseOnlyFieldId, FieldKey = "license_call_sign", Label = "License Call Sign", Type = "text", IsRequired = false, OrderIndex = 1 }
                    }
                }
            },
            "Certified True Copy (Licenses) Form", "1.0", true, null, false, PropagateToAllVariants: false), CancellationToken.None);
        licSaveRes.Succeeded.Should().BeTrue();

        // 2. Certificates (VarCertTrueCopy) MUST remain 100% untouched!
        var certLoaded = await getVarHandler.Handle(new GetFormByVariantIdQuery(varCertTrueCopy.Id), CancellationToken.None);
        certLoaded.Succeeded.Should().BeTrue();
        var certFields = certLoaded.Data!.Sections.SelectMany(s => s.Fields).ToList();
        certFields.Single(f => f.FieldId == docNoFieldId).Label.Should().Be("Permit / License / Certificate No.");
        certFields.Single(f => f.FieldId == docNoFieldId).IsRequired.Should().BeTrue();
        certFields.Should().Contain(f => f.FieldId == circumstancesFieldId, "removing Circumstances in Licenses must NOT exclude it in Certificates");
        certFields.Should().NotContain(f => f.FieldId == licenseOnlyFieldId, "adding a field in Licenses must NOT appear in Certificates");

        // 3. Permits (VarPermitTrueCopy) MUST also remain 100% untouched!
        var permLoaded = await getVarHandler.Handle(new GetFormByVariantIdQuery(varPermTrueCopy.Id), CancellationToken.None);
        permLoaded.Succeeded.Should().BeTrue();
        var permFields = permLoaded.Data!.Sections.SelectMany(s => s.Fields).ToList();
        permFields.Single(f => f.FieldId == docNoFieldId).Label.Should().Be("Permit / License / Certificate No.");
        permFields.Should().Contain(f => f.FieldId == circumstancesFieldId);
        permFields.Should().NotContain(f => f.FieldId == licenseOnlyFieldId);

        // 4. Customize Certificates independently -> "Certificate Number", then revert Licenses -> Certificates keeps its custom label!
        var certSaveRes = await saveVariantHandler.Handle(new SaveVariantFormCommand(
            varCertTrueCopy.Id,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "Document Details",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = docNoFieldId, FieldKey = "document_no", Label = "Certificate Number", Type = "text", IsRequired = true, OrderIndex = 0 },
                        new() { FieldId = circumstancesFieldId, FieldKey = "circumstances", Label = "Circumstances", Type = "textarea", IsRequired = true, OrderIndex = 1 }
                    }
                }
            },
            "Certified True Copy (Certificates) Form", "1.0", true, null, false, PropagateToAllVariants: false), CancellationToken.None);
        certSaveRes.Succeeded.Should().BeTrue();

        var reverted = await formRepo.RevertVariantFormAsync(varLicTrueCopy.Id, CancellationToken.None);
        reverted.Should().BeTrue();

        var certAfterLicRevert = await getVarHandler.Handle(new GetFormByVariantIdQuery(varCertTrueCopy.Id), CancellationToken.None);
        certAfterLicRevert.Data!.Sections[0].Fields.Single(f => f.FieldId == docNoFieldId).Label
            .Should().Be("Certificate Number", "reverting Licenses must not wipe Certificates' custom override");

        var licAfterRevert = await getVarHandler.Handle(new GetFormByVariantIdQuery(varLicTrueCopy.Id), CancellationToken.None);
        var licFieldsAfterRevert = licAfterRevert.Data!.Sections.SelectMany(s => s.Fields).ToList();
        licFieldsAfterRevert.Single(f => f.FieldId == docNoFieldId).Label.Should().Be("Permit / License / Certificate No.");
        licFieldsAfterRevert.Should().Contain(f => f.FieldId == circumstancesFieldId);
    }

    [Fact]
    public void AllMultiServiceAndSubstringVariantPairs_NeverCrossMatchOrLeakOverrides()
    {
        // NTC 1-18: MOBILE PHONES vs NON-MOBILE PHONES
        var cpeMobileNew = new ServiceVariant { Id = Guid.NewGuid(), Type = ServiceVariantType.New, Description = "MOBILE PHONES" };
        var cpeNonMobileNew = new ServiceVariant { Id = Guid.NewGuid(), Type = ServiceVariantType.New, Description = "NON-MOBILE PHONES" };
        FormFieldDto.MatchesServiceVariant("MOBILE PHONES (New)", cpeNonMobileNew).Should().BeFalse();
        FormRepository.VariantRuleMatchesVariant("MOBILE PHONES (New)", cpeNonMobileNew).Should().BeFalse();
        FormFieldDto.MatchesServiceVariant("MOBILE PHONES (New)", cpeMobileNew).Should().BeTrue();

        // NTC 1-18: Dealer Permit across Equipment vs Mobile Phone services
        var svcEquip = new Service { Id = Guid.NewGuid(), Name = "PERMITS FOR RADIO COMMUNICATIONS EQUIPMENT", Code = "NTC_EQUIP_PERMITS" };
        var svcMp = new Service { Id = Guid.NewGuid(), Name = "PERMITS FOR MOBILE PHONE", Code = "NTC_MP_PERMITS" };
        var varEquipDealerNew = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = svcEquip.Id, Service = svcEquip, Type = ServiceVariantType.New, Description = "Dealer Permit" };
        var varMpDealerNew = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = svcMp.Id, Service = svcMp, Type = ServiceVariantType.New, Description = "Dealer Permit" };
        FormFieldDto.MatchesServiceVariant(varEquipDealerNew.Id.ToString(), varMpDealerNew).Should().BeFalse();
        FormRepository.VariantRuleMatchesVariant(varEquipDealerNew.Id.ToString(), varMpDealerNew).Should().BeFalse();
        FormFieldDto.MatchesServiceVariant("Dealer Permit (New) — RADIO COMMUNICATIONS EQUIPMENT", varMpDealerNew).Should().BeFalse();
        FormFieldDto.MatchesServiceVariant("Dealer Permit (New) — MOBILE PHONE", varMpDealerNew).Should().BeTrue();

        // NTC 1-11: Radio Station License (FLM) vs Radio Station License - Microwave
        var rslFlmRen = new ServiceVariant { Id = Guid.NewGuid(), Type = ServiceVariantType.Renewal, Description = "Radio Station License" };
        var rslMicroRen = new ServiceVariant { Id = Guid.NewGuid(), Type = ServiceVariantType.Renewal, Description = "Radio Station License - Microwave" };
        FormFieldDto.MatchesServiceVariant("Radio Station License (Renewal)", rslMicroRen).Should().BeFalse();
        FormRepository.VariantRuleMatchesVariant("Radio Station License (Renewal)", rslMicroRen).Should().BeFalse();
        FormFieldDto.MatchesServiceVariant("Radio Station License (Renewal)", rslFlmRen).Should().BeTrue();

        // NTC 1-22: TVRO Commercial vs Non-Commercial
        var tvroComm = new ServiceVariant { Id = Guid.NewGuid(), Type = ServiceVariantType.NA, Description = "TVRO Registration Certificate (Commercial)" };
        var tvroNonComm = new ServiceVariant { Id = Guid.NewGuid(), Type = ServiceVariantType.NA, Description = "TVRO Registration Certificate (Non-Commercial)" };
        FormFieldDto.MatchesServiceVariant("TVRO Registration Certificate (Commercial)", tvroNonComm).Should().BeFalse();
        FormRepository.VariantRuleMatchesVariant("TVRO Registration Certificate (Commercial)", tvroNonComm).Should().BeFalse();
        FormFieldDto.MatchesServiceVariant("TVRO Registration Certificate (Commercial)", tvroComm).Should().BeTrue();

        // NTC 1-03: Amateur Radio Station License vs Lifetime Amateur Radio Station License for Class A
        var amaRslNew = new ServiceVariant { Id = Guid.NewGuid(), Type = ServiceVariantType.New, Description = "Amateur Radio Station License" };
        var amaLifeNew = new ServiceVariant { Id = Guid.NewGuid(), Type = ServiceVariantType.New, Description = "Lifetime Amateur Radio Station License for Class A" };
        FormFieldDto.MatchesServiceVariant("Amateur Radio Station License (New)", amaLifeNew).Should().BeFalse();
        FormRepository.VariantRuleMatchesVariant("Amateur Radio Station License (New)", amaLifeNew).Should().BeFalse();
        FormFieldDto.MatchesServiceVariant("Amateur Radio Station License (New)", amaRslNew).Should().BeTrue();
    }

    [Fact]
    public async Task RadioStationLicense_StationClassBranches_AutoHealLegacyNoneMarkersAndStripStaleEmbeddedConditionsOnClient()
    {
        using var context = CreateDbContext();
        var formRepo = new FormRepository(context);
        var variantRepo = new ServiceVariantRepository(context);
        var serviceRepo = new ServiceRepository(context);
        var contractValidator = new ContractFormValidator();

        var category = new ServiceCategory { Id = Guid.NewGuid(), Name = "Licensing", Code = "LIC", Type = ServiceCategoryType.License };
        var serviceId = Guid.NewGuid();
        var service = new Service { Id = serviceId, ServiceCategoryId = category.Id, ServiceCategory = category, Name = "Radio Station License", Code = "NTC_1_11", Contract = "{}" };
        var varNew = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Service = service, Type = ServiceVariantType.New, Description = "Radio Station License" };
        var varRenewal = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Service = service, Type = ServiceVariantType.Renewal, Description = "Radio Station License" };

        context.ServiceCategories.Add(category);
        context.Services.Add(service);
        context.ServiceVariants.AddRange(varNew, varRenewal);
        await context.SaveChangesAsync();

        var baseFormId = Guid.NewGuid();
        var stationClassId = Guid.NewGuid();
        var branch1StarterId = Guid.NewGuid();
        var branch1ExtraChildId = Guid.NewGuid();
        var branch2LinkedFieldId = Guid.NewGuid();
        var branch3LinkedSecFieldId = Guid.NewGuid();
        var standaloneMasterPoolId = Guid.NewGuid();

        // Seed an ALREADY-BROKEN legacy Base Form directly into the DB (bypassing SaveFormStructureAsync)
        // to simulate existing Radio Station License forms saved before this fix!
        var baseForm = new Form
        {
            Id = baseFormId,
            Key = "NTC_1_11",
            ServiceId = serviceId,
            Name = "Radio Station License",
            Version = "1.0",
            IsActive = true,
            IsDeleted = false,
            CreatedAt = DateTime.UtcNow,
            LastModifiedAt = DateTime.UtcNow
        };
        var fStationClass = new Field
        {
            Id = stationClassId,
            FieldKey = "station_class",
            Label = "Station Class",
            FieldType = "select",
            ValidationRules = "{\"options\":[{\"id\":\"o1\",\"label\":\"Fixed\",\"value\":\"Fixed\"},{\"id\":\"o2\",\"label\":\"Land Mobile\",\"value\":\"Land Mobile\"},{\"id\":\"o3\",\"label\":\"Base\",\"value\":\"Base\"}]}"
        };
        var fBranch1Starter = new Field
        {
            Id = branch1StarterId,
            FieldKey = "fixed_coordinates",
            Label = "Fixed Coordinates",
            FieldType = "text",
            // Stale embedded validationRules.condition from an earlier variant or __NONE__
            ValidationRules = "{\"condition\":{\"variants\":[\"__NONE__\"]},\"sectionVisibilityCondition\":\"{\\\"variants\\\":[\\\"__NONE__\\\"]}\"}"
        };
        var fBranch1ExtraChild = new Field
        {
            Id = branch1ExtraChildId,
            FieldKey = "fixed_antenna_height",
            Label = "Antenna Height",
            FieldType = "number",
            ValidationRules = "{\"condition\":{\"variants\":[\"__NONE__\"]}}"
        };
        var fBranch2Linked = new Field
        {
            Id = branch2LinkedFieldId,
            FieldKey = "mobile_unit_count",
            Label = "Mobile Unit Count",
            FieldType = "number",
            ValidationRules = "{\"condition\":{\"variants\":[\"__NONE__\"],\"fieldDependencies\":[{\"fieldKey\":\"station_class\",\"operator\":\"equals\",\"value\":\"Land Mobile\"}]}}"
        };
        var fBranch3SecField = new Field
        {
            Id = branch3LinkedSecFieldId,
            FieldKey = "base_call_sign",
            Label = "Base Call Sign",
            FieldType = "text",
            ValidationRules = "{\"condition\":{\"variants\":[\"__NONE__\"]}}"
        };
        var fStandalonePool = new Field
        {
            Id = standaloneMasterPoolId,
            FieldKey = "unused_master_pool_field",
            Label = "Unused Master Pool Field",
            FieldType = "text",
            ValidationRules = "{\"condition\":{\"variants\":[\"__NONE__\"]}}"
        };

        var secMain = new FormSection
        {
            Id = Guid.NewGuid(),
            FormId = baseFormId,
            Key = "station_details",
            Title = "Station Details",
            OrderIndex = 0
        };
        var secBranch1 = new FormSection
        {
            Id = Guid.NewGuid(),
            FormId = baseFormId,
            Key = "fixed_branch_details",
            Title = "Fixed Station Details",
            OrderIndex = 1,
            MetadataJson = "{\"visibilityCondition\":\"{\\\"fieldDependencies\\\":[{\\\"fieldKey\\\":\\\"station_class\\\",\\\"operator\\\":\\\"equals\\\",\\\"value\\\":\\\"Fixed\\\"}]}\"}"
        };
        var secBranch3 = new FormSection
        {
            Id = Guid.NewGuid(),
            FormId = baseFormId,
            Key = "base_branch_details",
            Title = "Base Station Details",
            OrderIndex = 2,
            // Linked Master Pool section retaining variants: ["__NONE__"] alongside fieldDependencies!
            MetadataJson = "{\"visibilityCondition\":\"{\\\"variants\\\":[\\\"__NONE__\\\"],\\\"fieldDependencies\\\":[{\\\"fieldKey\\\":\\\"station_class\\\",\\\"operator\\\":\\\"equals\\\",\\\"value\\\":\\\"Base\\\"}]}\"}"
        };

        context.Forms.Add(baseForm);
        context.Fields.AddRange(fStationClass, fBranch1Starter, fBranch1ExtraChild, fBranch2Linked, fBranch3SecField, fStandalonePool);
        context.FormSections.AddRange(secMain, secBranch1, secBranch3);
        context.SectionFields.AddRange(
            new SectionField { FormSectionId = secMain.Id, FieldId = stationClassId, OrderIndex = 0, IsRequired = true },
            // Linked Existing Master Pool field with variants:["__NONE__"] + fieldDependencies
            new SectionField { FormSectionId = secMain.Id, FieldId = branch2LinkedFieldId, OrderIndex = 1, VisibilityCondition = "{\"variants\":[\"__NONE__\"],\"fieldDependencies\":[{\"fieldKey\":\"station_class\",\"operator\":\"equals\",\"value\":\"Land Mobile\"}]}" },
            // Standalone Master Pool field with NO fieldDependencies -> MUST stay excluded!
            new SectionField { FormSectionId = secMain.Id, FieldId = standaloneMasterPoolId, OrderIndex = 2, VisibilityCondition = "{\"variants\":[\"__NONE__\"]}" },
            // Branch 1 section: starter field + palette-added child accidentally tagged __NONE__
            new SectionField { FormSectionId = secBranch1.Id, FieldId = branch1StarterId, OrderIndex = 0 },
            new SectionField { FormSectionId = secBranch1.Id, FieldId = branch1ExtraChildId, OrderIndex = 1, VisibilityCondition = "{\"variants\":[\"__NONE__\"]}" },
            // Branch 3 section: child field also accidentally tagged __NONE__
            new SectionField { FormSectionId = secBranch3.Id, FieldId = branch3LinkedSecFieldId, OrderIndex = 0, VisibilityCondition = "{\"variants\":[\"__NONE__\"]}" }
        );
        await context.SaveChangesAsync();

        // 1. Client loads Variant (New) WITHOUT even re-saving the broken Base Form!
        var getVarHandler = new GetFormByVariantIdQueryHandler(variantRepo, formRepo, serviceRepo, contractValidator);
        var clientRes = await getVarHandler.Handle(new GetFormByVariantIdQuery(varNew.Id), CancellationToken.None);

        clientRes.Succeeded.Should().BeTrue();
        var clientSections = clientRes.Data!.Sections;
        var clientFields = clientSections.SelectMany(s => s.Fields).ToList();

        // All 3 branches MUST be present and healed!
        clientSections.Select(s => s.Key).Should().Contain(new[] { "station_details", "fixed_branch_details", "base_branch_details" });
        clientFields.Select(f => f.FieldId).Should().Contain(new[]
        {
            stationClassId,
            branch1StarterId,
            branch1ExtraChildId,
            branch2LinkedFieldId,
            branch3LinkedSecFieldId
        });

        // Standalone Master Pool field (no fieldDependencies) MUST remain excluded!
        clientFields.Select(f => f.FieldId).Should().NotContain(standaloneMasterPoolId);

        // Static `__NONE__` markers MUST be stripped from runtime VisibilityConditions AND stale embedded validationRules.condition stripped!
        var dtoBranch2 = clientFields.Single(f => f.FieldId == branch2LinkedFieldId);
        dtoBranch2.VisibilityCondition.Should().Contain("station_class");
        dtoBranch2.VisibilityCondition.Should().NotContain("__NONE__");
        dtoBranch2.ValidationRules.Should().NotContain("\"condition\"");

        var dtoBranch1Child = clientFields.Single(f => f.FieldId == branch1ExtraChildId);
        dtoBranch1Child.VisibilityCondition.Should().BeNull("child field inside branch section inherits visibility from section, with no leftover __NONE__");
        dtoBranch1Child.ValidationRules.Should().NotContain("\"condition\"");

        var dtoSec3 = clientSections.Single(s => s.Key == "base_branch_details");
        dtoSec3.VisibilityCondition.Should().Contain("station_class");
        dtoSec3.VisibilityCondition.Should().NotContain("__NONE__");
        dtoSec3.MetadataJson.Should().NotContain("__NONE__");

        // 2. Variant A creates a brand-new branch field -> SyncVariantFormToBaseFormAsync must NOT pollute shared Field.ValidationRules["condition"]!
        var variantNewBranchFieldId = Guid.NewGuid();
        var saveVarHandler = new SaveVariantFormCommandHandler(variantRepo, formRepo);
        var saveVarRes = await saveVarHandler.Handle(new SaveVariantFormCommand(
            varNew.Id,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "station_details",
                    Title = "Station Details",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = stationClassId, FieldKey = "station_class", Label = "Station Class", Type = "select", IsRequired = true, OrderIndex = 0 },
                        new()
                        {
                            FieldId = variantNewBranchFieldId,
                            FieldKey = "new_branch_extra",
                            Label = "New Branch Extra",
                            Type = "text",
                            OrderIndex = 1,
                            VisibilityCondition = "{\"fieldDependencies\":[{\"fieldKey\":\"station_class\",\"operator\":\"equals\",\"value\":\"Fixed\"}]}",
                            ValidationRules = "{\"placeholder\":\"Enter extra\"}"
                        }
                    }
                }
            },
            "Radio Station License (New)", "1.0", true), CancellationToken.None);
        saveVarRes.Succeeded.Should().BeTrue();

        var persistedNewField = await context.Fields.FindAsync(variantNewBranchFieldId);
        persistedNewField.Should().NotBeNull();
        persistedNewField!.ValidationRules.Should().NotContain(varNew.Id.ToString(), "variant scoping must live strictly on SectionField.VisibilityCondition, never shared Field.ValidationRules");
    }

    [Fact]
    public async Task CopilotPR169_DraftIsolation_SiblingProtection_ChangedOnlyPropagation_FieldKeyCascade_AndActivationPriorFields()
    {
        using var context = CreateDbContext();
        var formRepo = new FormRepository(context);
        var variantRepo = new ServiceVariantRepository(context);
        var serviceRepo = new ServiceRepository(context);
        var contractValidator = new ContractFormValidator();

        var category = new ServiceCategory { Id = Guid.NewGuid(), Name = "Licensing", Code = "LIC", Type = ServiceCategoryType.License };
        var serviceId = Guid.NewGuid();
        var service = new Service { Id = serviceId, ServiceCategoryId = category.Id, ServiceCategory = category, Name = "Radio Permit", Code = "NTC_PR169", Contract = "{}" };
        var varA = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Service = service, Type = ServiceVariantType.New, Description = "Radio Permit" };
        var varB = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Service = service, Type = ServiceVariantType.Renewal, Description = "Radio Permit" };
        context.ServiceCategories.Add(category);
        context.Services.Add(service);
        context.ServiceVariants.AddRange(varA, varB);
        await context.SaveChangesAsync();

        var baseFormId = Guid.NewGuid();
        var f1Id = Guid.NewGuid();
        var f2Id = Guid.NewGuid();
        var fDeletedFromMasterId = Guid.NewGuid();

        // Seed Active Base Form v1.0 with 3 fields
        await formRepo.SaveFormStructureAsync(
            baseFormId, serviceId, "1.0", false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = f1Id, FieldKey = "station_type", Label = "Station Type", Type = "select", IsRequired = true, OrderIndex = 0, ValidationRules = "{\"options\":[{\"id\":\"o1\",\"label\":\"Fixed\",\"value\":\"Fixed\"}]}" },
                        new() { FieldId = f2Id, FieldKey = "power_watts", Label = "Power (W)", Type = "number", IsRequired = false, OrderIndex = 1, VisibilityCondition = "{\"field\":\"station_type\",\"operator\":\"equals\",\"value\":\"Fixed\"}" },
                        new() { FieldId = fDeletedFromMasterId, FieldKey = "legacy_permit_no", Label = "Legacy Permit No.", Type = "text", IsRequired = false, OrderIndex = 2 }
                    }
                }
            },
            "Radio Permit Form", true, "NTC_PR169");

        // Also seed a fee computation rule referencing "station_type" (key-only predicate)
        var compRule = new ServiceVariantComputationRule
        {
            Id = Guid.NewGuid(),
            ServiceVariantId = varA.Id,
            RuleName = "Fixed Fee",
            Priority = 1,
            ConditionsJson = "{\"combinator\":\"AND\",\"predicates\":[{\"source\":\"field\",\"fieldKey\":\"station_type\",\"operator\":\"equals\",\"value\":\"Fixed\"}]}",
            FormulaExpression = "FEE = LF",
            FeeRatesJson = "{\"LF\":500}",
            IsActive = true,
            IsDeleted = false,
            CreatedAt = DateTime.UtcNow
        };
        context.ServiceVariantComputationRules.Add(compRule);
        await context.SaveChangesAsync();

        // 1. Issue #3: Saving an INACTIVE draft Base Form v2.0 with a modified label on f1 MUST NOT mutate live Active Base Form v1.0!
        var baseDraftId = Guid.NewGuid();
        await formRepo.SaveFormStructureAsync(
            baseDraftId, serviceId, "2.0", false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = f1Id, FieldKey = "station_type", Label = "Draft Station Class", Type = "select", IsRequired = true, OrderIndex = 0, ValidationRules = "{\"options\":[{\"id\":\"o1\",\"label\":\"Fixed\",\"value\":\"Fixed\"}]}" },
                        new() { FieldId = f2Id, FieldKey = "power_watts", Label = "Power (W)", Type = "number", IsRequired = false, OrderIndex = 1 },
                        new() { FieldId = fDeletedFromMasterId, FieldKey = "legacy_permit_no", Label = "Legacy Permit No.", Type = "text", IsRequired = false, OrderIndex = 2 }
                    }
                }
            },
            "Radio Permit Form", isActive: false, "NTC_PR169");

        var liveBaseAfterDraft = await new GetFormByIdQueryHandler(formRepo, contractValidator)
            .Handle(new GetFormByIdQuery(baseFormId), CancellationToken.None);
        liveBaseAfterDraft.Data!.Sections[0].Fields.Single(f => f.FieldId == f1Id).Label.Should().Be("Station Type");

        var draftBaseRead = await new GetFormByIdQueryHandler(formRepo, contractValidator)
            .Handle(new GetFormByIdQuery(baseDraftId), CancellationToken.None);
        draftBaseRead.Data!.Sections[0].Fields.Single(f => f.FieldId == f1Id).Label.Should().Be("Draft Station Class");

        // 2. Issue #8 & #15: Master deletes fDeletedFromMasterId -> both variants snapshot & retain it;
        //    then Variant A edits fDeletedFromMasterId locally -> MUST NOT mutate Variant B's label!
        var updateHandler = new UpdateFormCommandHandler(formRepo, contractValidator);
        var masterDelRes = await updateHandler.Handle(new UpdateFormCommand(
            baseFormId, serviceId, "1.0", false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = f1Id, FieldKey = "station_type", Label = "Station Type", Type = "select", IsRequired = true, OrderIndex = 0, ValidationRules = "{\"options\":[{\"id\":\"o1\",\"label\":\"Fixed\",\"value\":\"Fixed\"}]}" },
                        new() { FieldId = f2Id, FieldKey = "power_watts", Label = "Power (W)", Type = "number", IsRequired = false, OrderIndex = 1 }
                    }
                }
            },
            "Radio Permit Form", true, "NTC_PR169", null, null, PropagateToCustomizedVariants: false), CancellationToken.None);
        masterDelRes.Succeeded.Should().BeTrue();

        var saveVarHandler = new SaveVariantFormCommandHandler(variantRepo, formRepo);
        var varALocalEdit = await saveVarHandler.Handle(new SaveVariantFormCommand(
            varA.Id,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = f1Id, FieldKey = "station_type", Label = "Variant A Station Type", Type = "select", IsRequired = true, OrderIndex = 0 },
                        new() { FieldId = f2Id, FieldKey = "power_watts", Label = "Power (W)", Type = "number", IsRequired = false, OrderIndex = 1 },
                        new() { FieldId = fDeletedFromMasterId, FieldKey = "legacy_permit_no", Label = "Variant A Permit Ref", Type = "text", IsRequired = false, OrderIndex = 2 }
                    }
                }
            },
            "Radio Permit (New)", "1.0", true, null, false, PropagateToAllVariants: false), CancellationToken.None);
        varALocalEdit.Succeeded.Should().BeTrue();

        var getVarHandler = new GetFormByVariantIdQueryHandler(variantRepo, formRepo, serviceRepo, contractValidator);
        var varBView = await getVarHandler.Handle(new GetFormByVariantIdQuery(varB.Id), CancellationToken.None);
        varBView.Data!.Sections[0].Fields.Single(f => f.FieldId == fDeletedFromMasterId).Label
            .Should().Be("Legacy Permit No.", "editing a Master-removed field in Variant A must NOT mutate sibling Variant B");

        // 3. Issue #10: Variant A now edits ONLY f2 with PropagateToAllVariants=true -> MUST NOT clobber Base/Variant B's f1 with Variant A's older local label!
        var varAPropEdit = await saveVarHandler.Handle(new SaveVariantFormCommand(
            varA.Id,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = f1Id, FieldKey = "station_type", Label = "Variant A Station Type", Type = "select", IsRequired = true, OrderIndex = 0 },
                        new() { FieldId = f2Id, FieldKey = "power_watts", Label = "Transmitter Power (Watts)", Type = "number", IsRequired = true, OrderIndex = 1 },
                        new() { FieldId = fDeletedFromMasterId, FieldKey = "legacy_permit_no", Label = "Variant A Permit Ref", Type = "text", IsRequired = false, OrderIndex = 2 }
                    }
                }
            },
            "Radio Permit (New)", "1.0", true, null, false, PropagateToAllVariants: true), CancellationToken.None);
        varAPropEdit.Succeeded.Should().BeTrue();

        var baseAfterProp = await new GetFormByIdQueryHandler(formRepo, contractValidator)
            .Handle(new GetFormByIdQuery(baseFormId), CancellationToken.None);
        baseAfterProp.Data!.Sections[0].Fields.Single(f => f.FieldId == f1Id).Label
            .Should().Be("Station Type", "untouched older local override on f1 must NOT overwrite Master when only f2 changed");
        baseAfterProp.Data!.Sections[0].Fields.Single(f => f.FieldId == f2Id).Label
            .Should().Be("Transmitter Power (Watts)", "edited f2 MUST propagate to Master");

        // 4. Issue #1: Create a draft v2.0 of Variant A (still containing fDeletedFromMasterId) and activate it ->
        //    MUST NOT resurrect fDeletedFromMasterId back into Master Base Form!
        var varADraftRes = await saveVarHandler.Handle(new SaveVariantFormCommand(
            varA.Id,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = f1Id, FieldKey = "station_type", Label = "Variant A Station Type", Type = "select", IsRequired = true, OrderIndex = 0 },
                        new() { FieldId = f2Id, FieldKey = "power_watts", Label = "Transmitter Power (Watts)", Type = "number", IsRequired = true, OrderIndex = 1 },
                        new() { FieldId = fDeletedFromMasterId, FieldKey = "legacy_permit_no", Label = "Variant A Permit Ref", Type = "text", IsRequired = false, OrderIndex = 2 }
                    }
                }
            },
            "Radio Permit (New)", "2.0", IsActive: false, CreateNewVersion: true), CancellationToken.None);
        varADraftRes.Succeeded.Should().BeTrue();

        var activateHandler = new ActivateFormCommandHandler(formRepo, contractValidator);
        var actRes = await activateHandler.Handle(new ActivateFormCommand(varADraftRes.Data!.FormId), CancellationToken.None);
        actRes.Succeeded.Should().BeTrue();

        var baseAfterActivate = await new GetFormByIdQueryHandler(formRepo, contractValidator)
            .Handle(new GetFormByIdQuery(baseFormId), CancellationToken.None);
        baseAfterActivate.Data!.Sections.SelectMany(s => s.Fields).Select(f => f.FieldId)
            .Should().NotContain(fDeletedFromMasterId, "activating a variant draft must NOT resurrect fields Master intentionally deleted");

        // 5. Issue #9: Renaming FieldKey "station_type" -> "radio_station_class" on Base Form cascades to ServiceVariantComputationRules!
        var renameRes = await updateHandler.Handle(new UpdateFormCommand(
            baseFormId, serviceId, "1.0", false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "general",
                    Title = "General",
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new() { FieldId = f1Id, FieldKey = "radio_station_class", Label = "Station Type", Type = "select", IsRequired = true, OrderIndex = 0, ValidationRules = "{\"options\":[{\"id\":\"o1\",\"label\":\"Fixed\",\"value\":\"Fixed\"}]}" },
                        new() { FieldId = f2Id, FieldKey = "power_watts", Label = "Transmitter Power (Watts)", Type = "number", IsRequired = true, OrderIndex = 1 }
                    }
                }
            },
            "Radio Permit Form", true, "NTC_PR169", null, null, PropagateToCustomizedVariants: false), CancellationToken.None);
        renameRes.Succeeded.Should().BeTrue();

        var updatedCompRule = await context.ServiceVariantComputationRules.FindAsync(compRule.Id);
        updatedCompRule!.ConditionsJson.Should().Contain("radio_station_class");
        updatedCompRule.ConditionsJson.Should().NotContain("station_type");
    }
}
