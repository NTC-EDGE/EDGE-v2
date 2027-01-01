using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Xunit;
using EDGE.Application.Forms.Commands.ImportForms;
using EDGE.Application.Forms.Dtos;
using EDGE.Application.Forms.Queries.ExportForms;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Persistence.Repositories;

namespace EDGE.Application.UnitTests.Forms;

public class FormExportImportTests
{
    private static ApplicationDbContext CreateDb(string prefix)
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"{prefix}_{Guid.NewGuid()}")
            .Options;
        return new ApplicationDbContext(options);
    }

    private static async Task<(Guid ServiceId, Guid VariantNewId, Guid VariantRenId)> SeedEnvironmentCatalogAsync(
        ApplicationDbContext ctx,
        string serviceCode,
        string serviceName)
    {
        var cat = new ServiceCategory
        {
            Id = Guid.NewGuid(),
            Name = "Permits",
            Code = "PRM",
            Type = ServiceCategoryType.Permit
        };
        var svcId = Guid.NewGuid();
        var svc = new Service
        {
            Id = svcId,
            ServiceCategoryId = cat.Id,
            ServiceCategory = cat,
            Name = serviceName,
            Code = serviceCode,
            Contract = "{}"
        };
        var varNewId = Guid.NewGuid();
        var varRenId = Guid.NewGuid();
        var varNew = new ServiceVariant
        {
            Id = varNewId,
            ServiceId = svcId,
            Type = ServiceVariantType.New,
            Description = "Amateur Permit",
            IsIndividual = true
        };
        var varRen = new ServiceVariant
        {
            Id = varRenId,
            ServiceId = svcId,
            Type = ServiceVariantType.Renewal,
            Description = "Amateur Permit",
            IsIndividual = true
        };

        ctx.ServiceCategories.Add(cat);
        ctx.Services.Add(svc);
        ctx.ServiceVariants.AddRange(varNew, varRen);
        await ctx.SaveChangesAsync();
        return (svcId, varNewId, varRenId);
    }

    [Fact]
    public async Task ExportAndCrossEnvironmentImport_MatchesByNaturalKeys_ReusesProdFieldIds_AndRespectsDraftVsActiveModes()
    {
        // ── 1. DEVELOPMENT DATABASE (source environment with its own GUIDs) ──
        await using var devCtx = CreateDb("dev_env");
        var devFormRepo = new FormRepository(devCtx);
        var (devSvcId, devVarNewId, devVarRenId) = await SeedEnvironmentCatalogAsync(
            devCtx,
            "CUSTOM_RADIO_SVC",
            "Custom Radio Service");

        var devTriggerFieldId = Guid.NewGuid();
        var devBranchFieldId = Guid.NewGuid();
        var devVarOnlyFieldId = Guid.NewGuid();
        var devBaseFormId = Guid.NewGuid();
        var devVarFormId = Guid.NewGuid();

        await devFormRepo.SaveFormStructureAsync(
            devBaseFormId,
            devSvcId,
            "1.0",
            false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "station_info",
                    Title = "Station Information",
                    Required = true,
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new()
                        {
                            FieldId = devTriggerFieldId,
                            FieldKey = "radio_band",
                            Label = "Radio Band",
                            Type = "select",
                            IsRequired = true,
                            OrderIndex = 0,
                            ValidationRules = "{\"options\":[{\"label\":\"VHF\",\"value\":\"VHF\"},{\"label\":\"UHF\",\"value\":\"UHF\"}]}"
                        },
                        new()
                        {
                            FieldId = devBranchFieldId,
                            FieldKey = "vhf_channel_plan",
                            Label = "VHF Channel Plan",
                            Type = "text",
                            IsRequired = false,
                            OrderIndex = 1,
                            VisibilityCondition = "{\"fieldDependencies\":[{\"fieldKey\":\"radio_band\",\"operator\":\"equals\",\"value\":\"VHF\"}]}",
                            ValidationRules = "{\"condition\":{\"fieldDependencies\":[{\"fieldKey\":\"radio_band\",\"operator\":\"equals\",\"value\":\"VHF\"}]}}"
                        }
                    }
                }
            },
            "Custom Radio Base Form",
            true,
            "CUSTOM_RADIO_SVC",
            null,
            null,
            CancellationToken.None);

        // Also add a customized Renewal Variant Form in Dev
        await devFormRepo.SaveFormStructureAsync(
            devVarFormId,
            devSvcId,
            "1.0",
            false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "renewal_details",
                    Title = "Renewal Details",
                    Required = true,
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new()
                        {
                            FieldId = devTriggerFieldId,
                            FieldKey = "radio_band",
                            Label = "Radio Band",
                            Type = "select",
                            IsRequired = true,
                            OrderIndex = 0
                        },
                        new()
                        {
                            FieldId = devVarOnlyFieldId,
                            FieldKey = "previous_license_no",
                            Label = "Previous License Number",
                            Type = "text",
                            IsRequired = true,
                            OrderIndex = 1
                        }
                    }
                }
            },
            "Amateur Permit (Renewal) Form",
            true,
            $"var_{devVarRenId}",
            devVarRenId,
            devBaseFormId,
            CancellationToken.None);

        // Export by Service (including customized variants)
        var exportHandler = new ExportFormsQueryHandler(devFormRepo);
        var exportServiceRes = await exportHandler.Handle(
            new ExportFormsQuery(Scope: "service", ServiceId: devSvcId, IncludeCustomizedVariants: true),
            CancellationToken.None);

        exportServiceRes.Succeeded.Should().BeTrue();
        var exportedPkg = exportServiceRes.Data!;
        exportedPkg.SchemaVersion.Should().Be("1.0");
        exportedPkg.Forms.Should().HaveCount(2);
        exportedPkg.Forms[0].IsVariantForm.Should().BeFalse();
        exportedPkg.Forms[1].IsVariantForm.Should().BeTrue();
        exportedPkg.Forms[0].Sections[0].Fields[1].VisibilityCondition.Should().Contain("\"fieldKey\":\"radio_band\"");
        exportedPkg.Forms[0].Sections[0].Fields[1].VisibilityCondition.Should().NotContain(devTriggerFieldId.ToString());

        // Export by Variant alone (testing non-customized variant fallback too)
        var exportUnmodifiedVarRes = await exportHandler.Handle(
            new ExportFormsQuery(Scope: "variant", ServiceVariantId: devVarNewId),
            CancellationToken.None);
        exportUnmodifiedVarRes.Succeeded.Should().BeTrue();
        exportUnmodifiedVarRes.Data!.Forms.Should().HaveCount(1);
        exportUnmodifiedVarRes.Data.Forms[0].IsVariantForm.Should().BeTrue();
        exportUnmodifiedVarRes.Data.Forms[0].Variant!.Type.Should().Be("New");

        // ── 2. PRODUCTION DATABASE (completely different GUIDs!) ──
        await using var prodCtx = CreateDb("prod_env");
        var prodFormRepo = new FormRepository(prodCtx);
        var prodSvcRepo = new ServiceRepository(prodCtx);
        var prodVarRepo = new ServiceVariantRepository(prodCtx);

        var (prodSvcId, _, prodVarRenId) = await SeedEnvironmentCatalogAsync(
            prodCtx,
            "CUSTOM_RADIO_SVC",
            "Custom Radio Service");

        // Seed an EXISTING active v1.0 Base Form in Prod with a pre-existing Field for "radio_band" (different FieldId!)
        var prodExistingRadioBandFieldId = Guid.NewGuid();
        var prodExistingBaseFormId = Guid.NewGuid();
        await prodFormRepo.SaveFormStructureAsync(
            prodExistingBaseFormId,
            prodSvcId,
            "1.0",
            false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "station_info",
                    Title = "Station Information",
                    Required = true,
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new()
                        {
                            FieldId = prodExistingRadioBandFieldId,
                            FieldKey = "radio_band",
                            Label = "Radio Band",
                            Type = "select",
                            IsRequired = true,
                            OrderIndex = 0
                        }
                    }
                }
            },
            "Original Prod Base Form",
            true,
            "CUSTOM_RADIO_SVC",
            null,
            null,
            CancellationToken.None);

        // 2a. Dry-run Preview in Prod (create_draft mode)
        var previewHandler = new PreviewImportFormsCommandHandler(prodFormRepo, prodSvcRepo, prodVarRepo);
        var previewRes = await previewHandler.Handle(
            new PreviewImportFormsCommand(exportedPkg, new FormImportOptionsDto { PublishMode = "create_draft" }),
            CancellationToken.None);

        previewRes.Succeeded.Should().BeTrue();
        previewRes.Data!.CanImport.Should().BeTrue();
        previewRes.Data.ImportableFormsCount.Should().Be(2);
        previewRes.Data.UnmatchedFormsCount.Should().Be(0);
        previewRes.Data.Items[0].MatchedServiceId.Should().Be(prodSvcId);
        previewRes.Data.Items[0].PlannedAction.Should().Be("create_draft");
        previewRes.Data.Items[0].PlannedVersion.Should().Be("2.0");
        previewRes.Data.Items[0].FieldsReusedCount.Should().Be(1); // radio_band reused!
        previewRes.Data.Items[0].FieldsCreatedCount.Should().Be(1); // vhf_channel_plan new!
        previewRes.Data.Items[1].MatchedVariantId.Should().Be(prodVarRenId);

        // 2b. Commit Import as Draft (must NOT alter live active v1.0!)
        var commitHandler = new ImportFormsCommandHandler(prodFormRepo, prodSvcRepo, prodVarRepo);
        var draftCommitRes = await commitHandler.Handle(
            new ImportFormsCommand(exportedPkg, new FormImportOptionsDto { PublishMode = "create_draft" }),
            CancellationToken.None);

        draftCommitRes.Succeeded.Should().BeTrue();
        draftCommitRes.Data!.ImportedCount.Should().Be(2);
        draftCommitRes.Data.Items[0].IsActive.Should().BeFalse();
        draftCommitRes.Data.Items[0].Version.Should().Be("2.0");

        // Verify original active v1.0 Base Form in Prod is STILL active and untouched
        var prodLiveBase = await prodFormRepo.GetByIdAsync(prodExistingBaseFormId, CancellationToken.None);
        prodLiveBase!.IsActive.Should().BeTrue();
        prodLiveBase.Sections.First().SectionFields.Should().HaveCount(1);

        // Verify the imported Draft v2.0 REUSED prodExistingRadioBandFieldId (never orphaned Prod submissions!)
        var importedDraftBaseId = draftCommitRes.Data.Items[0].FormId!.Value;
        var importedDraftBase = await prodFormRepo.GetByIdAsync(importedDraftBaseId, CancellationToken.None);
        importedDraftBase!.IsActive.Should().BeFalse();
        importedDraftBase.Sections.First().SectionFields.Should().Contain(sf => sf.FieldId == prodExistingRadioBandFieldId);
        importedDraftBase.Sections.First().SectionFields.Should().Contain(sf =>
            sf.Field!.FieldKey == "vhf_channel_plan" &&
            sf.VisibilityCondition != null &&
            sf.VisibilityCondition.Contains("\"fieldKey\":\"radio_band\""));

        // 2c. Commit Import with update_active mode -> updates active v1.0 in place
        var activeCommitRes = await commitHandler.Handle(
            new ImportFormsCommand(exportedPkg, new FormImportOptionsDto { PublishMode = "update_active" }),
            CancellationToken.None);

        activeCommitRes.Succeeded.Should().BeTrue();
        activeCommitRes.Data!.Items[0].FormId.Should().Be(prodExistingBaseFormId);
        activeCommitRes.Data.Items[0].IsActive.Should().BeTrue();

        var updatedProdLive = await prodFormRepo.GetByIdAsync(prodExistingBaseFormId, CancellationToken.None);
        updatedProdLive!.Sections.First().SectionFields.Should().HaveCount(2);
        updatedProdLive.Sections.First().SectionFields.Should().Contain(sf => sf.FieldId == prodExistingRadioBandFieldId);
    }

    [Fact]
    public async Task ImportFormsCommandValidator_RejectsInvalidSchemaVersionAndInvalidFieldKey()
    {
        var validator = new ImportFormsCommandValidator();

        var badVersionCmd = new ImportFormsCommand(
            new FormExportPackageDto
            {
                SchemaVersion = "9.9",
                Forms = new List<ExportedFormItemDto>
                {
                    new()
                    {
                        FormKey = "TEST",
                        Name = "Test",
                        Sections = new List<ExportedSectionDto>
                        {
                            new()
                            {
                                Key = "sec",
                                Title = "Section",
                                Fields = new List<ExportedFieldDto>
                                {
                                    new() { FieldKey = "Invalid-Key", Label = "Bad", Type = "text" }
                                }
                            }
                        }
                    }
                }
            },
            new FormImportOptionsDto { PublishMode = "invalid_mode" });

        var res = await validator.ValidateAsync(badVersionCmd);
        res.IsValid.Should().BeFalse();
        res.Errors.Should().Contain(e => e.ErrorMessage.Contains("schemaVersion"));
        res.Errors.Should().Contain(e => e.ErrorMessage.Contains("snake_case"));
        res.Errors.Should().Contain(e => e.ErrorMessage.Contains("PublishMode"));
    }

    [Fact]
    public async Task ExportAndImport_PreservesConditionalOptionBranches_BranchSections_RepeaterColumns_VariantRules_AndBackupRestore()
    {
        // 1. Setup complex Dev form with conditional option branch field, branch section,
        //    repeater columns with per-column conditions, repeatConfig, accessPolicy,
        //    and Dev variant GUIDs in variants / variantOverrides / sectionVariantTitles.
        await using var devCtx = CreateDb("dev_branches");
        var devFormRepo = new FormRepository(devCtx);
        var devVarRepo = new ServiceVariantRepository(devCtx);
        var (devSvcId, devVarNewId, devVarRenId) = await SeedEnvironmentCatalogAsync(
            devCtx,
            "BRANCH_TEST_SVC",
            "Branch Test Service");

        var devModeFieldId = Guid.NewGuid();
        var devBranchFieldId = Guid.NewGuid();
        var devBranchSecFieldId = Guid.NewGuid();
        var devRepeaterFieldId = Guid.NewGuid();
        var devBaseFormId = Guid.NewGuid();

        var branchFieldVis = $"{{\"variants\":[\"{devVarNewId}\"],\"fieldDependencies\":[{{\"fieldId\":\"{devModeFieldId}\",\"operator\":\"equals\",\"value\":\"Corporate\"}}]}}";
        var branchFieldVal = $"{{\"variantOverrides\":{{\"{devVarNewId}\":{{\"label\":\"Corporate TIN (New)\"}},\"{devVarNewId}::form::{devBaseFormId}\":{{\"label\":\"Stale Draft Override\"}}}},\"accessPolicy\":{{\"mode\":\"client_editable\",\"requiredForEvaluator\":true}}}}";
        var branchSecVis = $"{{\"fieldDependencies\":[{{\"fieldId\":\"{devModeFieldId}\",\"operator\":\"equals\",\"value\":\"Corporate\"}}]}}";
        var branchSecMeta = $"{{\"visibilityCondition\":{System.Text.Json.JsonSerializer.Serialize(branchSecVis)},\"repeatConfig\":{{\"enabled\":true,\"minInstances\":1,\"maxInstances\":5}},\"accessPolicy\":{{\"mode\":\"client_editable\"}},\"sectionVariantTitles\":{{\"{devVarRenId}\":\"Corporate Renewal Details\"}}}}";
        var repeaterRules = $"{{\"repeaterColumns\":[{{\"key\":\"unit_type\",\"label\":\"Unit Type\",\"type\":\"select\",\"options\":[{{\"label\":\"Fixed\",\"value\":\"Fixed\"}},{{\"label\":\"Mobile\",\"value\":\"Mobile\"}}],\"sourceFieldId\":\"{devModeFieldId}\"}},{{\"key\":\"plate_no\",\"label\":\"Plate No\",\"type\":\"text\",\"condition\":{{\"columnKey\":\"unit_type\",\"operator\":\"equals\",\"value\":\"Mobile\"}}}}]}}";

        await devFormRepo.SaveFormStructureAsync(
            devBaseFormId,
            devSvcId,
            "1.0",
            false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "applicant_profile",
                    Title = "Applicant Profile",
                    Required = true,
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new()
                        {
                            FieldId = devModeFieldId,
                            FieldKey = "application_mode",
                            Label = "Application Mode",
                            Type = "select",
                            IsRequired = true,
                            OrderIndex = 0,
                            ValidationRules = "{\"options\":[{\"label\":\"Individual\",\"value\":\"Individual\"},{\"label\":\"Corporate\",\"value\":\"Corporate\"}]}"
                        },
                        new()
                        {
                            FieldId = devBranchFieldId,
                            FieldKey = "company_tin",
                            Label = "Company TIN",
                            Type = "text",
                            IsRequired = false,
                            OrderIndex = 1,
                            VisibilityCondition = branchFieldVis,
                            ValidationRules = branchFieldVal
                        },
                        new()
                        {
                            FieldId = devRepeaterFieldId,
                            FieldKey = "equipment_list",
                            Label = "Equipment List",
                            Type = "repeater",
                            IsRequired = false,
                            OrderIndex = 2,
                            ValidationRules = repeaterRules
                        }
                    }
                },
                new()
                {
                    Key = "corporate_branch_section",
                    Title = "Corporate Details",
                    Required = false,
                    OrderIndex = 1,
                    VisibilityCondition = branchSecVis,
                    MetadataJson = branchSecMeta,
                    Fields = new List<FormFieldDto>
                    {
                        new()
                        {
                            FieldId = devBranchSecFieldId,
                            FieldKey = "sec_registration_no",
                            Label = "SEC Registration Number",
                            Type = "text",
                            IsRequired = true,
                            OrderIndex = 0
                        }
                    }
                }
            },
            "Branch Test Base Form",
            true,
            "BRANCH_TEST_SVC",
            null,
            null,
            CancellationToken.None);

        // Export All Forms (full backup) with serviceVariantRepository wired (same as DI)
        var devExportHandler = new ExportFormsQueryHandler(devFormRepo, devVarRepo);
        var backupRes = await devExportHandler.Handle(
            new ExportFormsQuery(Scope: "all", IncludeCustomizedVariants: true),
            CancellationToken.None);

        backupRes.Succeeded.Should().BeTrue();
        var backupPkg = backupRes.Data!;
        backupPkg.Forms.Should().HaveCount(1);

        var exportedForm = backupPkg.Forms[0];
        exportedForm.Sections.Should().HaveCount(2);

        // Verify ZERO Dev fieldId or Dev variant GUIDs leaked into exported rules or metadata
        var expBranchField = exportedForm.Sections[0].Fields.Single(f => f.FieldKey == "company_tin");
        expBranchField.VisibilityCondition.Should().Contain("\"fieldKey\":\"application_mode\"");
        expBranchField.VisibilityCondition.Should().Contain("Amateur Permit (New)");
        expBranchField.VisibilityCondition.Should().NotContain(devModeFieldId.ToString());
        expBranchField.VisibilityCondition.Should().NotContain(devVarNewId.ToString());
        expBranchField.ValidationRules.Should().Contain("Amateur Permit (New)");
        expBranchField.ValidationRules.Should().NotContain(devVarNewId.ToString());
        expBranchField.ValidationRules.Should().NotContain("::form::");

        var expRepeater = exportedForm.Sections[0].Fields.Single(f => f.FieldKey == "equipment_list");
        expRepeater.ValidationRules.Should().Contain("\"columnKey\":\"unit_type\"");
        expRepeater.ValidationRules.Should().Contain("\"sourceFieldKey\":\"application_mode\"");

        var expBranchSec = exportedForm.Sections[1];
        expBranchSec.Key.Should().Be("corporate_branch_section");
        expBranchSec.VisibilityCondition.Should().Contain("\"fieldKey\":\"application_mode\"");
        expBranchSec.VisibilityCondition.Should().NotContain(devModeFieldId.ToString());
        expBranchSec.MetadataJson.Should().Contain("repeatConfig");
        expBranchSec.MetadataJson.Should().Contain("Corporate Renewal Details");
        expBranchSec.MetadataJson.Should().Contain("Amateur Permit (Renewal)");
        expBranchSec.MetadataJson.Should().NotContain(devVarRenId.ToString());

        // 2. Import into a fresh Production DB (different Service/Variant/Field GUIDs)
        await using var prodCtx = CreateDb("prod_branches");
        var prodFormRepo = new FormRepository(prodCtx);
        var prodSvcRepo = new ServiceRepository(prodCtx);
        var prodVarRepo = new ServiceVariantRepository(prodCtx);
        var (prodSvcId, _, _) = await SeedEnvironmentCatalogAsync(
            prodCtx,
            "BRANCH_TEST_SVC",
            "Branch Test Service");

        var prodCommitHandler = new ImportFormsCommandHandler(prodFormRepo, prodSvcRepo, prodVarRepo);
        var importRes = await prodCommitHandler.Handle(
            new ImportFormsCommand(backupPkg, new FormImportOptionsDto { PublishMode = "update_active" }),
            CancellationToken.None);

        importRes.Succeeded.Should().BeTrue();
        importRes.Data!.ImportedCount.Should().Be(1);

        var prodFormId = importRes.Data.Items[0].FormId!.Value;
        var prodForm = await prodFormRepo.GetByIdAsync(prodFormId, CancellationToken.None);
        prodForm.Should().NotBeNull();
        prodForm!.Sections.Where(s => !s.IsDeleted).Should().HaveCount(2);

        var prodBranchSec = prodForm.Sections.Single(s => !s.IsDeleted && s.Key == "corporate_branch_section");
        prodBranchSec.MetadataJson.Should().Contain("application_mode");
        prodBranchSec.MetadataJson.Should().Contain("repeatConfig");
        prodBranchSec.MetadataJson.Should().Contain("Amateur Permit (Renewal)");
        prodBranchSec.SectionFields.Should().ContainSingle(sf => sf.Field!.FieldKey == "sec_registration_no");

        var prodModeFieldIdBefore = prodForm.Sections
            .Single(s => !s.IsDeleted && s.Key == "applicant_profile")
            .SectionFields.Single(sf => sf.Field!.FieldKey == "application_mode").FieldId;

        // 3. Simulate Backup & Restore on Production:
        //    Export backup from Prod -> accidentally remove the branch section -> restore from backup!
        var prodExportHandler = new ExportFormsQueryHandler(prodFormRepo, prodVarRepo);
        var prodBackup = (await prodExportHandler.Handle(
            new ExportFormsQuery(Scope: "all", IncludeCustomizedVariants: true),
            CancellationToken.None)).Data!;

        // Simulate accidental edit deleting the branch section
        await prodFormRepo.SaveFormStructureAsync(
            prodFormId,
            prodSvcId,
            "1.0",
            false,
            new List<FormSectionDto>
            {
                new()
                {
                    Key = "applicant_profile",
                    Title = "Applicant Profile",
                    Required = true,
                    OrderIndex = 0,
                    Fields = new List<FormFieldDto>
                    {
                        new()
                        {
                            FieldId = prodModeFieldIdBefore,
                            FieldKey = "application_mode",
                            Label = "Application Mode",
                            Type = "select",
                            IsRequired = true,
                            OrderIndex = 0
                        }
                    }
                }
            },
            "Accidentally Stripped Form",
            true,
            "BRANCH_TEST_SVC",
            null,
            null,
            CancellationToken.None);

        var stripped = await prodFormRepo.GetByIdAsync(prodFormId, CancellationToken.None);
        stripped!.Sections.Where(s => !s.IsDeleted).Should().HaveCount(1);

        // Restore from backup!
        var restoreRes = await prodCommitHandler.Handle(
            new ImportFormsCommand(prodBackup, new FormImportOptionsDto { PublishMode = "update_active" }),
            CancellationToken.None);

        restoreRes.Succeeded.Should().BeTrue();
        var restored = await prodFormRepo.GetByIdAsync(prodFormId, CancellationToken.None);
        restored!.Sections.Where(s => !s.IsDeleted).Should().HaveCount(2);
        restored.Sections.Single(s => !s.IsDeleted && s.Key == "applicant_profile")
            .SectionFields.Single(sf => sf.Field!.FieldKey == "application_mode").FieldId
            .Should().Be(prodModeFieldIdBefore);
        restored.Sections.Should().Contain(s =>
            !s.IsDeleted &&
            s.Key == "corporate_branch_section" &&
            s.MetadataJson != null &&
            s.MetadataJson.Contains("application_mode"));
    }

    [Fact]
    public async Task ExportImport_RestrictsVariantToResolvedService_FiltersDraftSnapshot_PreservesLegacyConditions_AndRewritesTopLevelShorthand()
    {
        using var db = CreateDb("pr169_export_import");
        var formRepo = new FormRepository(db);
        var svcRepo = new ServiceRepository(db);
        var varRepo = new ServiceVariantRepository(db);

        var cat = new ServiceCategory { Id = Guid.NewGuid(), Name = "Copy", Code = "CPY", Type = ServiceCategoryType.Certificate };
        var svcCertId = Guid.NewGuid();
        var svcLicId = Guid.NewGuid();
        var svcCert = new Service { Id = svcCertId, ServiceCategoryId = cat.Id, ServiceCategory = cat, Name = "Copy of Certificates", Code = "NTC_1_21", Contract = "{}" };
        var svcLic = new Service { Id = svcLicId, ServiceCategoryId = cat.Id, ServiceCategory = cat, Name = "Copy of Licenses", Code = "NTC_COPY_LICENSES", Contract = "{}" };
        var varCertCtc = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = svcCertId, Service = svcCert, Type = ServiceVariantType.NA, Description = "Certified True Copy" };
        var varCertDup = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = svcCertId, Service = svcCert, Type = ServiceVariantType.NA, Description = "Duplicate Copy" };
        var varLicCtc = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = svcLicId, Service = svcLic, Type = ServiceVariantType.NA, Description = "Certified True Copy" };

        db.ServiceCategories.Add(cat);
        db.Services.AddRange(svcCert, svcLic);
        db.ServiceVariants.AddRange(varCertCtc, varCertDup, varLicCtc);
        await db.SaveChangesAsync();

        var parentId = Guid.NewGuid();
        var legacyCondFieldId = Guid.NewGuid();
        var poolOnlyFieldId = Guid.NewGuid();
        var certOnlyFieldId = Guid.NewGuid();

        // Seed Base Form with:
        // - legacy field whose ONLY visibility rule is ValidationRules.condition (sf.VisibilityCondition == null) using top-level shorthand { "field": "<parentId>" }
        // - Master-Pool-only __NONE__ field
        // - varCertCtc-only field
        var baseForm = new Form
        {
            Id = Guid.NewGuid(),
            Key = "NTC_1_21",
            ServiceId = svcCertId,
            Name = "NTC 1-21 Copy",
            Version = "1.0",
            IsActive = true
        };
        var fParent = new Field
        {
            Id = parentId,
            FieldKey = "copy_reason",
            Label = "Copy Reason",
            FieldType = "select",
            ValidationRules = "{\"options\":[{\"id\":\"o1\",\"label\":\"Lost\",\"value\":\"option_1\"}]}"
        };
        var fLegacy = new Field
        {
            Id = legacyCondFieldId,
            FieldKey = "affidavit_no",
            Label = "Affidavit No.",
            FieldType = "text",
            ValidationRules = $"{{\"condition\":{{\"field\":\"{parentId}\",\"operator\":\"equals\",\"value\":\"option_1\"}}}}"
        };
        var fPool = new Field
        {
            Id = poolOnlyFieldId,
            FieldKey = "unused_pool_item",
            Label = "Unused Pool Item",
            FieldType = "text"
        };
        var fCertOnly = new Field
        {
            Id = certOnlyFieldId,
            FieldKey = "cert_only_item",
            Label = "Cert Only Item",
            FieldType = "text"
        };
        var sec = new FormSection { Id = Guid.NewGuid(), FormId = baseForm.Id, Key = "details", Title = "Details", OrderIndex = 0 };
        db.Forms.Add(baseForm);
        db.Fields.AddRange(fParent, fLegacy, fPool, fCertOnly);
        db.FormSections.Add(sec);
        db.SectionFields.AddRange(
            new SectionField { FormSectionId = sec.Id, FieldId = parentId, OrderIndex = 0 },
            new SectionField { FormSectionId = sec.Id, FieldId = legacyCondFieldId, OrderIndex = 1, VisibilityCondition = null },
            new SectionField { FormSectionId = sec.Id, FieldId = poolOnlyFieldId, OrderIndex = 2, VisibilityCondition = "{\"variants\":[\"__NONE__\"]}" },
            new SectionField { FormSectionId = sec.Id, FieldId = certOnlyFieldId, OrderIndex = 3, VisibilityCondition = $"{{\"variants\":[\"{varCertCtc.Id}\"]}}" }
        );
        await db.SaveChangesAsync();

        // 1. Issue #5 & #20: FormFieldDto.FromSectionField preserves legacy ValidationRules.condition onto VisibilityCondition
        //    AND preserves stored option value "option_1"
        var parentDto = FormFieldDto.FromSectionField(sec.SectionFields.First(x => x.FieldId == parentId), varLicCtc);
        parentDto.Options.Should().ContainSingle(o => o.Label == "Lost" && o.Value == "option_1");

        var legacyDto = FormFieldDto.FromSectionField(sec.SectionFields.First(x => x.FieldId == legacyCondFieldId), varLicCtc);
        legacyDto.VisibilityCondition.Should().Contain(parentId.ToString());
        legacyDto.ValidationRules.Should().NotContain("\"condition\"");

        // 2. Issue #6 & #16: Export rewrites top-level shorthand { "field": "<guid>" } -> "fieldKey": "copy_reason"
        //    AND portable variant name includes service code ("Certified True Copy — NTC_1_21")
        var exportHandler = new ExportFormsQueryHandler(formRepo, varRepo);
        var expRes = await exportHandler.Handle(new ExportFormsQuery(Scope: "form", FormId: baseForm.Id), CancellationToken.None);
        expRes.Succeeded.Should().BeTrue();
        var expFields = expRes.Data!.Forms.Single().Sections.Single().Fields;
        var expLegacy = expFields.Single(f => f.FieldKey == "affidavit_no");
        expLegacy.VisibilityCondition.Should().Contain("copy_reason");
        expLegacy.VisibilityCondition.Should().NotContain(parentId.ToString());
        var expCertOnly = expFields.Single(f => f.FieldKey == "cert_only_item");
        expCertOnly.VisibilityCondition.Should().NotBeNullOrWhiteSpace();
        using (var certVisDoc = System.Text.Json.JsonDocument.Parse(expCertOnly.VisibilityCondition!))
        {
            certVisDoc.RootElement.GetProperty("variants")[0].GetString()
                .Should().Be("Certified True Copy — NTC_1_21");
        }

        // 3. Issue #2: Importing a variant form for NTC_COPY_LICENSES strictly resolves to varLicCtc (never varCertCtc)
        var licOnlyPkg = new FormExportPackageDto
        {
            SchemaVersion = "1.0",
            Scope = "variant",
            Forms = new List<ExportedFormItemDto>
            {
                new()
                {
                    FormKey = "var_lic_ctc",
                    Name = "Copy of Licenses Variant",
                    Version = "1.0",
                    IsVariantForm = true,
                    Service = new ExportedServiceRefDto { Code = "NTC_COPY_LICENSES", Name = "Copy of Licenses" },
                    Variant = new ExportedVariantRefDto { Type = "NA", Description = "Certified True Copy" },
                    Sections = new List<ExportedSectionDto>
                    {
                        new()
                        {
                            Key = "details",
                            Title = "Details",
                            OrderIndex = 0,
                            Fields = new List<ExportedFieldDto>
                            {
                                new() { FieldKey = "copy_reason", Label = "Copy Reason", Type = "select", OrderIndex = 0 }
                            }
                        }
                    }
                }
            }
        };
        var importHandler = new ImportFormsCommandHandler(formRepo, svcRepo, varRepo);
        var licRes = await importHandler.Handle(
            new ImportFormsCommand(licOnlyPkg, new FormImportOptionsDto { PublishMode = "update_active" }),
            CancellationToken.None);
        licRes.Succeeded.Should().BeTrue();
        (await formRepo.GetActiveVariantFormAsync(varLicCtc.Id, CancellationToken.None)).Should().NotBeNull();
        (await formRepo.GetActiveVariantFormAsync(varCertCtc.Id, CancellationToken.None)).Should().BeNull();

        // 4. Issue #4: Importing a draft variant form for varCertDup snapshots ONLY varCertDup's filtered effective layout
        //    (MUST NOT include __NONE__ pool item or varCertCtc-only item in the materialized active v1.0 snapshot!)
        var draftPkg = new FormExportPackageDto
        {
            SchemaVersion = "1.0",
            Scope = "variant",
            Forms = new List<ExportedFormItemDto>
            {
                new()
                {
                    FormKey = "var_cert_dup",
                    Name = "Copy of Certificates Duplicate Draft",
                    Version = "2.0",
                    IsVariantForm = true,
                    Service = new ExportedServiceRefDto { Code = "NTC_1_21", Name = "Copy of Certificates" },
                    Variant = new ExportedVariantRefDto { Type = "NA", Description = "Duplicate Copy" },
                    Sections = new List<ExportedSectionDto>
                    {
                        new()
                        {
                            Key = "details",
                            Title = "Details",
                            OrderIndex = 0,
                            Fields = new List<ExportedFieldDto>
                            {
                                new() { FieldKey = "copy_reason", Label = "Copy Reason", Type = "select", OrderIndex = 0 }
                            }
                        }
                    }
                }
            }
        };

        var importRes = await importHandler.Handle(
            new ImportFormsCommand(draftPkg, new FormImportOptionsDto { PublishMode = "create_draft" }),
            CancellationToken.None);
        importRes.Succeeded.Should().BeTrue();

        var activeDupSnapshot = await formRepo.GetActiveVariantFormAsync(varCertDup.Id, CancellationToken.None);
        activeDupSnapshot.Should().NotBeNull();
        var activeDupFieldKeys = activeDupSnapshot!.Sections.SelectMany(s => s.SectionFields).Select(sf => sf.Field!.FieldKey).ToList();
        activeDupFieldKeys.Should().Contain("copy_reason");
        activeDupFieldKeys.Should().NotContain("unused_pool_item", "initial v1.0 snapshot must exclude __NONE__ master-pool items");
        activeDupFieldKeys.Should().NotContain("cert_only_item", "initial v1.0 snapshot must exclude sibling variant items");
    }
}
