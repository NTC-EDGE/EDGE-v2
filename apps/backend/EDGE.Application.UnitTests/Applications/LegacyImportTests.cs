using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Applications.Commands.LegacyImport;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Applications.Queries.GetLegacyImportBatches;
using EDGE.Application.Applications.Queries.GetLegacyImportTemplateSchema;
using EDGE.Application.Common.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Persistence.Repositories;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;

namespace EDGE.Application.UnitTests.Applications;

public sealed class LegacyImportTests
{
    private static ApplicationDbContext CreateDb()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"LegacyImport_{Guid.NewGuid():N}")
            .Options;
        return new ApplicationDbContext(options);
    }

    [Fact]
    public void Validators_RejectMissingServiceMissingTenantEmptyBatchesAndOversizedChunks()
    {
        var schemaValidator = new GetLegacyImportTemplateSchemaQueryValidator();
        schemaValidator.Validate(new GetLegacyImportTemplateSchemaQuery(Guid.Empty, Guid.NewGuid(), null)).IsValid.Should().BeFalse();
        schemaValidator.Validate(new GetLegacyImportTemplateSchemaQuery(Guid.NewGuid(), Guid.Empty, null)).IsValid.Should().BeFalse();
        schemaValidator.Validate(new GetLegacyImportTemplateSchemaQuery(Guid.NewGuid(), Guid.NewGuid(), null)).IsValid.Should().BeTrue();

        var valValidator = new ValidateLegacyImportCommandValidator();
        valValidator.Validate(new ValidateLegacyImportCommand(Guid.Empty, Guid.NewGuid(), null, "MS Access", new List<LegacyImportRowInputDto> { new() { RowNumber = 2 } })).IsValid.Should().BeFalse();
        valValidator.Validate(new ValidateLegacyImportCommand(Guid.NewGuid(), Guid.Empty, null, "MS Access", new List<LegacyImportRowInputDto> { new() { RowNumber = 2 } })).IsValid.Should().BeFalse();
        valValidator.Validate(new ValidateLegacyImportCommand(Guid.NewGuid(), Guid.NewGuid(), null, "MS Access", new List<LegacyImportRowInputDto>())).IsValid.Should().BeFalse();

        var oversized = Enumerable.Range(1, 501).Select(i => new LegacyImportRowInputDto { RowNumber = i }).ToList();
        valValidator.Validate(new ValidateLegacyImportCommand(Guid.NewGuid(), Guid.NewGuid(), null, "MS Access", oversized)).IsValid.Should().BeFalse();

        var commitValidator = new CommitLegacyImportCommandValidator();
        commitValidator.Validate(new CommitLegacyImportCommand(
            Guid.NewGuid(), Guid.Empty, null, "MS Access", null, true, "Admin", null, null, new List<LegacyImportRowInputDto> { new() { RowNumber = 2 } })).IsValid.Should().BeFalse();
        commitValidator.Validate(new CommitLegacyImportCommand(
            Guid.NewGuid(), Guid.NewGuid(), null, "", null, true, "Admin", null, null, new List<LegacyImportRowInputDto> { new() { RowNumber = 2 } })).IsValid.Should().BeFalse();
        commitValidator.Validate(new CommitLegacyImportCommand(
            Guid.NewGuid(), Guid.NewGuid(), null, "MS Access", "LEG-2026-01", true, "Admin", null, null, new List<LegacyImportRowInputDto> { new() { RowNumber = 2 } })).IsValid.Should().BeTrue();
    }

    [Fact]
    public async Task SchemaDrivenMultiSheetLegacyImport_ValidatesRequiredFormFieldsAndPersistsEquipmentFrequencies()
    {
        await using var db = CreateDb();

        var region1Id = Guid.NewGuid();
        var region10Id = Guid.NewGuid();
        var tenantR1Id = Guid.NewGuid();
        var tenantR10Id = Guid.NewGuid();

        var region1 = new Region { Id = region1Id, Code = "R01", Name = "Region I - Ilocos Region" };
        var region10 = new Region { Id = region10Id, Code = "R10", Name = "Region X - Northern Mindanao" };
        var tenantR1 = new Tenant { Id = tenantR1Id, Code = "NTC-R01", Name = "NTC Region I - Ilocos Region", RegionId = region1Id, Region = region1 };
        var tenantR10 = new Tenant { Id = tenantR10Id, Code = "NTC-R10", Name = "NTC Region X - Northern Mindanao", RegionId = region10Id, Region = region10 };
        db.Regions.AddRange(region1, region10);
        db.Tenants.AddRange(tenantR1, tenantR10);

        db.FieldOffices.Add(new FieldOffice
        {
            Id = Guid.NewGuid(),
            TenantId = tenantR1Id,
            Code = "R01-MAIN",
            Name = "Region I - Main Office",
            Category = FieldOfficeCategory.Main,
            IsActive = true
        });

        var licCategory = new ServiceCategory { Id = Guid.NewGuid(), Name = "Licenses", Code = "LIC" };
        db.ServiceCategories.Add(licCategory);

        var rslServiceId = Guid.NewGuid();
        var rslService = new Service
        {
            Id = rslServiceId,
            Code = "RSL-COMM",
            Name = "Commercial Radio Station License",
            ServiceCategoryId = licCategory.Id,
            ServiceCategory = licCategory
        };
        var rslNew = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = rslServiceId, Description = "New", Type = ServiceVariantType.New };
        var rslRenewal = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = rslServiceId, Description = "Renewal", Type = ServiceVariantType.Renewal };
        db.Services.Add(rslService);
        db.ServiceVariants.AddRange(rslNew, rslRenewal);

        // Seed Form Builder schema with:
        // - Personal info sync-back field (must be excluded from Excel template, populated on commit)
        // - Evaluator-only field (must be excluded)
        // - Signature field (must be excluded)
        // - Required scalar dropdown ("Class of Station")
        // - Required scalar text ("Call Sign")
        // - Required Spreadsheet tabular field ("Equipment & Frequencies") with 3 columns
        // - Optional Repeater tabular field ("Authorized Sites") with 2 columns
        var syncFullNameFieldId = Guid.Parse("fd000000-0000-0000-0000-000000000001");
        var stationClassFieldId = Guid.NewGuid();
        var callSignFieldId = Guid.NewGuid();
        var evaluatorNotesFieldId = Guid.NewGuid();
        var signatureFieldId = Guid.NewGuid();
        var equipmentSheetFieldId = Guid.NewGuid();
        var sitesRepeaterFieldId = Guid.NewGuid();

        var formId = Guid.NewGuid();
        var form = new Form
        {
            Id = formId,
            ServiceId = rslServiceId,
            Key = "rsl_comm_v1",
            Name = "Commercial RSL Form",
            Version = "1.0",
            IsActive = true,
            Sections = new List<FormSection>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    FormId = formId,
                    Key = "applicant",
                    Title = "Applicant Information",
                    OrderIndex = 0,
                    SectionFields = new List<SectionField>
                    {
                        new()
                        {
                            Id = Guid.NewGuid(),
                            FieldId = syncFullNameFieldId,
                            IsRequired = true,
                            OrderIndex = 0,
                            Field = new Field { Id = syncFullNameFieldId, FieldType = "text", Label = "Full Name", SyncBackOnSubmit = true }
                        }
                    }
                },
                new()
                {
                    Id = Guid.NewGuid(),
                    FormId = formId,
                    Key = "station_details",
                    Title = "Station Particulars",
                    OrderIndex = 1,
                    SectionFields = new List<SectionField>
                    {
                        new()
                        {
                            Id = Guid.NewGuid(),
                            FieldId = stationClassFieldId,
                            IsRequired = true,
                            OrderIndex = 0,
                            Field = new Field
                            {
                                Id = stationClassFieldId,
                                FieldType = "dropdown",
                                Label = "Class of Station",
                                ValidationRules = "{\"options\":[\"Base\",\"Mobile\",\"Portable\",\"Repeater\"]}"
                            }
                        },
                        new()
                        {
                            Id = Guid.NewGuid(),
                            FieldId = callSignFieldId,
                            IsRequired = true,
                            OrderIndex = 1,
                            Field = new Field { Id = callSignFieldId, FieldType = "text", Label = "Call Sign" }
                        },
                        new()
                        {
                            Id = Guid.NewGuid(),
                            FieldId = evaluatorNotesFieldId,
                            IsRequired = false,
                            OrderIndex = 2,
                            Field = new Field
                            {
                                Id = evaluatorNotesFieldId,
                                FieldType = "text",
                                Label = "Internal Evaluator Remarks",
                                ValidationRules = "{\"accessPolicy\":{\"mode\":\"evaluator_only\"}}"
                            }
                        },
                        new()
                        {
                            Id = Guid.NewGuid(),
                            FieldId = equipmentSheetFieldId,
                            IsRequired = true,
                            OrderIndex = 3,
                            Field = new Field
                            {
                                Id = equipmentSheetFieldId,
                                FieldType = "spreadsheet",
                                Label = "Equipment & Frequencies",
                                ValidationRules = "{\"repeaterColumns\":[{\"key\":\"makeModel\",\"label\":\"Make / Model\",\"type\":\"text\",\"required\":true},{\"key\":\"serialNo\",\"label\":\"Serial No.\",\"type\":\"text\",\"required\":true},{\"key\":\"frequency\",\"label\":\"Assigned Frequency\",\"type\":\"text\",\"required\":true}]}"
                            }
                        },
                        new()
                        {
                            Id = Guid.NewGuid(),
                            FieldId = sitesRepeaterFieldId,
                            IsRequired = false,
                            OrderIndex = 4,
                            Field = new Field
                            {
                                Id = sitesRepeaterFieldId,
                                FieldType = "repeater",
                                Label = "Authorized Sites",
                                ValidationRules = "{\"repeaterColumns\":[{\"key\":\"siteName\",\"label\":\"Site Name\",\"type\":\"text\",\"required\":true},{\"key\":\"coordinates\",\"label\":\"Coordinates\",\"type\":\"text\",\"required\":false}]}"
                            }
                        }
                    }
                },
                new()
                {
                    Id = Guid.NewGuid(),
                    FormId = formId,
                    Key = "declaration",
                    Title = "Declaration",
                    OrderIndex = 2,
                    SectionFields = new List<SectionField>
                    {
                        new()
                        {
                            Id = Guid.NewGuid(),
                            FieldId = signatureFieldId,
                            IsRequired = true,
                            OrderIndex = 0,
                            Field = new Field { Id = signatureFieldId, FieldType = "signature", Label = "Applicant Signature" }
                        }
                    }
                }
            }
        };
        db.Forms.Add(form);

        var existingClient = new User
        {
            Id = Guid.NewGuid(),
            Email = "ops@ilocosradio.ph",
            FirstName = "Ilocos",
            LastName = "Radio"
        };
        db.Users.Add(existingClient);

        // Existing released document in Region I for DB duplicate detection
        var existingAppId = Guid.NewGuid();
        db.Applications.Add(new Domain.Entities.Application
        {
            Id = existingAppId,
            TenantId = tenantR1Id,
            RegionId = region1Id,
            Status = ApplicationStatus.Completed
        });
        db.IssuedDocumentDetails.Add(new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicationId = existingAppId,
            DocumentType = "License",
            FormNumber = "NTC-R01-EXISTING-01",
            LicenseNumber = "LIC-R01-EXISTING-01",
            IssueDate = new DateTime(2024, 1, 10, 0, 0, 0, DateTimeKind.Utc),
            ApprovalStage = IssuanceApprovalStage.Released
        });

        await db.SaveChangesAsync();

        var repo = new LegacyImportRepository(db, new FormRepository(db));
        var schemaHandler = new GetLegacyImportTemplateSchemaQueryHandler(repo);
        var validateHandler = new ValidateLegacyImportCommandHandler(repo);
        var commitHandler = new CommitLegacyImportCommandHandler(repo);
        var batchesHandler = new GetLegacyImportBatchesQueryHandler(repo);

        // 1. Verify Form Builder Template Schema extraction
        var schemaRes = await schemaHandler.Handle(
            new GetLegacyImportTemplateSchemaQuery(tenantR1Id, rslServiceId, rslNew.Id),
            CancellationToken.None);

        schemaRes.Succeeded.Should().BeTrue();
        var schema = schemaRes.Data!;
        schema.FormId.Should().Be(formId);
        schema.FieldOffices.Should().Contain("Region I - Main Office");
        schema.ScalarFields.Select(s => s.Label).Should().BeEquivalentTo(new[] { "Class of Station", "Call Sign" });
        schema.ScalarFields.Single(s => s.FieldId == stationClassFieldId).AllowedOptions
            .Should().Contain(new[] { "Base", "Mobile", "Portable", "Repeater" });
        schema.TabularFields.Should().HaveCount(2);
        var eqTab = schema.TabularFields.Single(t => t.FieldId == equipmentSheetFieldId);
        eqTab.StorageMode.Should().Be("spreadsheet");
        eqTab.SheetName.Should().Be("Equipment & Frequencies");
        eqTab.Columns.Select(c => c.Key).Should().ContainInOrder("makeModel", "serialNo", "frequency");
        var siteTab = schema.TabularFields.Single(t => t.FieldId == sitesRepeaterFieldId);
        siteTab.StorageMode.Should().Be("repeater");

        // 2. Prepare upload rows:
        //    Row 2: Valid Company RSL with 3 equipment/frequency rows + 1 site row (matches client email)
        //    Row 3: Duplicate of existing DB record
        //    Row 4: Missing required scalar field ("Call Sign") + missing required child column ("Assigned Frequency")
        var uploadRows = new List<LegacyImportRowInputDto>
        {
            new()
            {
                RowNumber = 2,
                RecordKey = "RSL-KEY-001",
                ApplicantType = "Company",
                CompanyName = "Ilocos Dispatch Radio Corp.",
                Address = "San Fernando City, La Union",
                ContactNumber = "09171234567",
                Email = "ops@ilocosradio.ph",
                FormNumber = "NTC-R01-2024-9001",
                LicenseNumber = "LIC-R01-2024-9001",
                IssueDate = "45292", // 2024-01-01
                ExpiryDate = "2027-01-01",
                OfficialReceiptNumber = "OR-MSACCESS-9001",
                AmountPaid = 1450m,
                IssuedByStaffName = "Engr. Legacy RD",
                FormFieldValues = new Dictionary<string, string>
                {
                    [stationClassFieldId.ToString()] = "repeater", // tests canonical casing normalization
                    [callSignFieldId.ToString()] = "DWG204"
                },
                TabularFieldRows = new Dictionary<string, List<Dictionary<string, string>>>
                {
                    [equipmentSheetFieldId.ToString()] = new()
                    {
                        new() { ["makeModel"] = "Motorola SLR5300", ["serialNo"] = "SN-001", ["frequency"] = "155.125 MHz" },
                        new() { ["makeModel"] = "Motorola XPR4550", ["serialNo"] = "SN-002", ["frequency"] = "155.250 MHz" },
                        new() { ["makeModel"] = "ICOM IC-F5061D", ["serialNo"] = "SN-003", ["frequency"] = "155.375 MHz" },
                    },
                    [sitesRepeaterFieldId.ToString()] = new()
                    {
                        new() { ["siteName"] = "Mt. Santo Tomas Relay", ["coordinates"] = "16.33N, 120.56E" }
                    }
                }
            },
            new()
            {
                RowNumber = 3,
                RecordKey = "RSL-KEY-DUP",
                ApplicantType = "Company",
                CompanyName = "Duplicate Corp",
                FormNumber = "NTC-R01-EXISTING-01",
                IssueDate = "2024-01-10",
                FormFieldValues = new Dictionary<string, string>
                {
                    [stationClassFieldId.ToString()] = "Base",
                    [callSignFieldId.ToString()] = "DWG999"
                },
                TabularFieldRows = new Dictionary<string, List<Dictionary<string, string>>>
                {
                    [equipmentSheetFieldId.ToString()] = new()
                    {
                        new() { ["makeModel"] = "ICOM", ["serialNo"] = "SN-DUP", ["frequency"] = "156.000 MHz" }
                    }
                }
            },
            new()
            {
                RowNumber = 4,
                RecordKey = "RSL-KEY-BAD",
                ApplicantType = "Company",
                CompanyName = "Incomplete Radio Inc.",
                FormNumber = "NTC-R01-2024-BAD",
                IssueDate = "2024-02-01",
                FormFieldValues = new Dictionary<string, string>
                {
                    [stationClassFieldId.ToString()] = "Mobile"
                    // Missing required Call Sign!
                },
                TabularFieldRows = new Dictionary<string, List<Dictionary<string, string>>>
                {
                    [equipmentSheetFieldId.ToString()] = new()
                    {
                        new() { ["makeModel"] = "Kenwood TK-7180", ["serialNo"] = "SN-BAD" } // Missing required Assigned Frequency!
                    }
                }
            }
        };

        var orphanRows = new List<LegacyImportOrphanChildRowDto>
        {
            new() { SheetName = "Equipment & Frequencies", RowNumber = 7, RecordKey = "UNKNOWN-KEY-99", Summary = "ICOM IC-2300H" }
        };

        // 3. Validate dry-run
        var valRes = await validateHandler.Handle(
            new ValidateLegacyImportCommand(tenantR1Id, rslServiceId, rslNew.Id, "MS Access", uploadRows, orphanRows),
            CancellationToken.None);

        valRes.Succeeded.Should().BeTrue();
        var valData = valRes.Data!;
        valData.TotalRows.Should().Be(3);
        valData.ValidCount.Should().Be(1);
        valData.DuplicateCount.Should().Be(1);
        valData.ErrorCount.Should().Be(1);
        valData.MatchedClientCount.Should().Be(1);
        valData.TotalChildRows.Should().Be(6); // 3 + 1 on row 2, 1 on row 3, 1 on row 4
        valData.OrphanChildRows.Should().HaveCount(1);

        var row2Val = valData.Rows.Single(r => r.RowNumber == 2);
        row2Val.Status.Should().Be("Valid");
        row2Val.ChildEquipmentRowCount.Should().Be(4); // 3 equipment + 1 site
        row2Val.ScalarFieldsCapturedCount.Should().Be(2);
        row2Val.MatchedClientUserId.Should().Be(existingClient.Id);

        var row4Val = valData.Rows.Single(r => r.RowNumber == 4);
        row4Val.Status.Should().Be("Error");
        row4Val.Errors.Should().Contain(e => e.Contains("Call Sign", StringComparison.OrdinalIgnoreCase));
        row4Val.Errors.Should().Contain(e => e.Contains("Assigned Frequency", StringComparison.OrdinalIgnoreCase));

        // 4. Commit with SkipDuplicates = true
        var commitRes = await commitHandler.Handle(
            new CommitLegacyImportCommand(
                TargetTenantId: tenantR1Id,
                ServiceId: rslServiceId,
                ServiceVariantId: rslNew.Id,
                SourceSystem: "MS Access",
                BatchCode: "LEG-2026-SCHEMA01",
                SkipDuplicates: true,
                ImportedByName: "Regional Admin R01",
                ImportedByUserId: null,
                IpAddress: "127.0.0.1",
                Rows: uploadRows),
            CancellationToken.None);

        commitRes.Succeeded.Should().BeTrue();
        commitRes.Data!.ImportedCount.Should().Be(1);
        commitRes.Data.SkippedDuplicateCount.Should().Be(1);
        commitRes.Data.FailedCount.Should().Be(1);
        commitRes.Data.LinkedClientCount.Should().Be(1);

        // Live OfficialReceipts table untouched
        (await db.OfficialReceipts.CountAsync()).Should().Be(0);

        // Verify native FormSubmission + FormFieldValues persisted cleanly
        var importedApp = await db.Applications.SingleAsync(a => a.DataEntryMethod == DataEntryMethod.LegacyImport);
        importedApp.Status.Should().Be(ApplicationStatus.Completed);

        var submission = await db.FormSubmissions
            .Include(fs => fs.FieldValues)
            .SingleAsync(fs => fs.ApplicationId == importedApp.Id);
        submission.FormId.Should().Be(formId);

        // Scalar field normalized to canonical dropdown option "Repeater"
        submission.FieldValues.Single(v => v.FieldId == stationClassFieldId).Value.Should().Be("Repeater");
        submission.FieldValues.Single(v => v.FieldId == callSignFieldId).Value.Should().Be("DWG204");
        // Applicant sync-back field populated
        submission.FieldValues.Single(v => v.FieldId == syncFullNameFieldId).Value.Should().Be("Ilocos Dispatch Radio Corp.");

        // Spreadsheet tabular field serialized as native spreadsheet envelope with 3 equipment rows
        var eqFieldValue = submission.FieldValues.Single(v => v.FieldId == equipmentSheetFieldId).Value;
        TabularFieldPayloadHelper.IsSpreadsheetEnvelope(eqFieldValue).Should().BeTrue();
        TabularFieldPayloadHelper.TryCountNonEmptyRows(eqFieldValue, out var eqRowCount).Should().BeTrue();
        eqRowCount.Should().Be(3);

        // Repeater tabular field serialized as JSON array with 1 site row
        var siteFieldValue = submission.FieldValues.Single(v => v.FieldId == sitesRepeaterFieldId).Value;
        TabularFieldPayloadHelper.IsSpreadsheetEnvelope(siteFieldValue).Should().BeFalse();
        TabularFieldPayloadHelper.TryCountNonEmptyRows(siteFieldValue, out var siteRowCount).Should().BeTrue();
        siteRowCount.Should().Be(1);

        // IssuedDocumentDetail auto-derived CallSign, StationClass, and joined Frequencies!
        var issuedDoc = await db.IssuedDocumentDetails.SingleAsync(d => d.ApplicationId == importedApp.Id);
        issuedDoc.CallSign.Should().Be("DWG204");
        issuedDoc.StationClass.Should().Be("Repeater");
        issuedDoc.FrequencyBand.Should().Contain("155.125 MHz");
        issuedDoc.FrequencyBand.Should().Contain("155.375 MHz");

        // Cross-region Verify Document finds it immediately from Region X
        var verifyRepo = new DocumentVerificationRepository(db);
        var verified = await verifyRepo.SearchInternalIssuedDocumentsAsync(
            query: "LIC-R01-2024-9001",
            detectedQrCode: null,
            documentType: null,
            status: null,
            regionId: null,
            callerTenantId: tenantR10Id,
            page: 1,
            pageSize: 10);

        verified.TotalCount.Should().Be(1);
        var verifiedItem = verified.Items.Single();
        verifiedItem.IsCrossRegion.Should().BeTrue();
        verifiedItem.GranteeName.Should().Be("Ilocos Dispatch Radio Corp.");
        verifiedItem.CallSign.Should().Be("DWG204");

        // Batch history pagination returns the batch
        var batches = await batchesHandler.Handle(
            new GetLegacyImportBatchesQuery(tenantR1Id, Page: 1, PageSize: 10),
            CancellationToken.None);
        batches.Succeeded.Should().BeTrue();
        batches.Data!.TotalCount.Should().Be(1);
        batches.Data.Items.Single().BatchCode.Should().Be("LEG-2026-SCHEMA01");
    }

    [Fact]
    public async Task AccessGuard_RejectsClientUser_AndAllowsAuthorizedRegionalOfficer()
    {
        var currentUserMock = new Mock<ICurrentUserService>();
        currentUserMock.Setup(u => u.IsSuperAdminClaim).Returns(false);
        currentUserMock.Setup(u => u.IsAdminClaim).Returns(false);

        var clientAuth = new Mock<IUserAuthorizationService>();
        clientAuth.Setup(a => a.HasAnyPermissionAsync(It.IsAny<IEnumerable<string>>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        (await LegacyImportAccessGuard.CanAccessAsync(currentUserMock.Object, clientAuth.Object))
            .Should().BeFalse();

        var officerAuth = new Mock<IUserAuthorizationService>();
        officerAuth.Setup(a => a.HasAnyPermissionAsync(
            It.Is<IEnumerable<string>>(p => p.Contains(Permissions.ImportCsvApplications)),
            It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        (await LegacyImportAccessGuard.CanAccessAsync(currentUserMock.Object, officerAuth.Object))
            .Should().BeTrue();
    }

    [Fact]
    public async Task ServiceLevelImport_ExposesAllVariantsInSchema_AndValidatesMixedVariantRowsAndSingleVariantAutoDefault()
    {
        await using var db = CreateDb();

        var regionId = Guid.NewGuid();
        var provinceId = Guid.NewGuid();
        var municipalityId = Guid.NewGuid();
        var barangayId = Guid.NewGuid();
        var tenantId = Guid.NewGuid();
        var region = new Region { Id = regionId, Code = "R07", Name = "Region VII (Central Visayas)" };
        var province = new Province { Id = provinceId, RegionId = regionId, Region = region, Code = "CEB", Name = "Cebu" };
        var municipality = new Municipality { Id = municipalityId, ProvinceId = provinceId, Province = province, Code = "CEB-C", Name = "Cebu City" };
        var barangay = new Barangay { Id = barangayId, MunicipalityId = municipalityId, Municipality = municipality, Code = "MAB", Name = "Mabolo" };
        var tenant = new Tenant { Id = tenantId, Code = "NTC-R07", Name = "NTC Region VII", RegionId = regionId, Region = region };
        db.Regions.Add(region);
        db.Provinces.Add(province);
        db.Municipalities.Add(municipality);
        db.Barangays.Add(barangay);
        db.Tenants.Add(tenant);

        var licCat = new ServiceCategory { Id = Guid.NewGuid(), Name = "Licenses", Code = "LIC" };
        db.ServiceCategories.Add(licCat);

        var rslServiceId = Guid.NewGuid();
        var rslService = new Service
        {
            Id = rslServiceId,
            Code = "RSL-MIX",
            Name = "Mixed Variant Radio License",
            ServiceCategoryId = licCat.Id,
            ServiceCategory = licCat
        };
        var rslNew = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = rslServiceId, Description = "New", Type = ServiceVariantType.New };
        var rslRenewal = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = rslServiceId, Description = "Renewal", Type = ServiceVariantType.Renewal };
        db.Services.Add(rslService);
        db.ServiceVariants.AddRange(rslNew, rslRenewal);

        var callSignFieldId = Guid.NewGuid();
        var prevLicenseFieldId = Guid.NewGuid();
        var formId = Guid.NewGuid();
        db.Forms.Add(new Form
        {
            Id = formId,
            ServiceId = rslServiceId,
            Key = "rsl_mix_v1",
            Name = "Mixed RSL Form",
            Version = "1.0",
            IsActive = true,
            Sections = new List<FormSection>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    FormId = formId,
                    Key = "station_details",
                    Title = "Station Details",
                    OrderIndex = 0,
                    SectionFields = new List<SectionField>
                    {
                        new()
                        {
                            Id = Guid.NewGuid(),
                            FieldId = callSignFieldId,
                            IsRequired = true,
                            OrderIndex = 0,
                            Field = new Field { Id = callSignFieldId, FieldType = "text", Label = "Call Sign" }
                        },
                        new()
                        {
                            Id = Guid.NewGuid(),
                            FieldId = prevLicenseFieldId,
                            IsRequired = true,
                            OrderIndex = 1,
                            VisibilityCondition = "{\"variants\":[\"Renewal\"]}",
                            Field = new Field { Id = prevLicenseFieldId, FieldType = "text", Label = "Previous License No." }
                        }
                    }
                }
            }
        });

        // Also seed a single-variant service to verify graceful auto-default when blank
        var singleSvcId = Guid.NewGuid();
        var singleSvc = new Service
        {
            Id = singleSvcId,
            Code = "CERT-ONE",
            Name = "Single Variant Certificate",
            ServiceCategoryId = licCat.Id,
            ServiceCategory = licCat
        };
        var singleVariant = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = singleSvcId, Description = "Standard", Type = ServiceVariantType.New };
        db.Services.Add(singleSvc);
        db.ServiceVariants.Add(singleVariant);

        await db.SaveChangesAsync();

        var repo = new LegacyImportRepository(db, new FormRepository(db));
        var schemaHandler = new GetLegacyImportTemplateSchemaQueryHandler(repo);
        var validateHandler = new ValidateLegacyImportCommandHandler(repo);
        var commitHandler = new CommitLegacyImportCommandHandler(repo);

        // 1. Service-level schema (serviceVariantId == null) exposes all variants and keeps variant-only field optional on shared template
        var schemaRes = await schemaHandler.Handle(
            new GetLegacyImportTemplateSchemaQuery(tenantId, rslServiceId, null),
            CancellationToken.None);

        schemaRes.Succeeded.Should().BeTrue();
        var schema = schemaRes.Data!;
        schema.SelectedVariantId.Should().BeNull();
        schema.Variants.Select(v => v.DisplayName).Should().BeEquivalentTo(new[] { "New", "Renewal" });
        schema.ScalarFields.Single(f => f.FieldId == callSignFieldId).IsRequired.Should().BeTrue();
        schema.ScalarFields.Single(f => f.FieldId == prevLicenseFieldId).IsRequired.Should().BeFalse();

        // 2. Mixed-variant workbook validation (New + Renewal + missing Renewal-only field + blank variant + typo variant)
        var mixedRows = new List<LegacyImportRowInputDto>
        {
            new()
            {
                RowNumber = 2,
                TransactionType = "New",
                ApplicantType = "Individual",
                FirstName = "Ana",
                LastName = "Reyes",
                Region = "Region VII (Central Visayas)",
                Province = "Cebu",
                CityMunicipality = "Cebu City",
                Barangay = "Mabolo",
                StreetAddress = "456 MJ Cuenco Ave",
                ZipCode = "6000",
                LicenseNumber = "LIC-R07-NEW-01",
                IssueDate = "2024-03-01",
                FormFieldValues = new Dictionary<string, string>
                {
                    [callSignFieldId.ToString()] = "DU7AAA"
                }
            },
            new()
            {
                RowNumber = 3,
                TransactionType = "Renewal",
                ApplicantType = "Individual",
                FirstName = "Ben",
                LastName = "Cruz",
                LicenseNumber = "LIC-R07-REN-01",
                IssueDate = "2024-03-05",
                FormFieldValues = new Dictionary<string, string>
                {
                    [callSignFieldId.ToString()] = "DU7BBB",
                    [prevLicenseFieldId.ToString()] = "LIC-R07-OLD-99"
                }
            },
            new()
            {
                RowNumber = 4,
                TransactionType = "Renewal",
                ApplicantType = "Individual",
                FirstName = "Cara",
                LastName = "Lim",
                LicenseNumber = "LIC-R07-REN-BAD",
                IssueDate = "2024-03-06",
                FormFieldValues = new Dictionary<string, string>
                {
                    [callSignFieldId.ToString()] = "DU7CCC"
                    // Missing Renewal-only required Previous License No.!
                }
            },
            new()
            {
                RowNumber = 5,
                TransactionType = null,
                ApplicantType = "Individual",
                FirstName = "Dan",
                LastName = "Tan",
                LicenseNumber = "LIC-R07-BLANK-VAR",
                IssueDate = "2024-03-07",
                FormFieldValues = new Dictionary<string, string>
                {
                    [callSignFieldId.ToString()] = "DU7DDD"
                }
            },
            new()
            {
                RowNumber = 6,
                TransactionType = "Renewall",
                ApplicantType = "Individual",
                FirstName = "Eli",
                LastName = "Go",
                LicenseNumber = "LIC-R07-TYPO-VAR",
                IssueDate = "2024-03-08",
                FormFieldValues = new Dictionary<string, string>
                {
                    [callSignFieldId.ToString()] = "DU7EEE"
                }
            }
        };

        var valRes = await validateHandler.Handle(
            new ValidateLegacyImportCommand(tenantId, rslServiceId, null, "MS Access", mixedRows),
            CancellationToken.None);

        valRes.Succeeded.Should().BeTrue();
        var val = valRes.Data!;
        val.ValidCount.Should().Be(2);
        val.ErrorCount.Should().Be(3);

        val.Rows.Single(r => r.RowNumber == 2).Status.Should().Be("Valid");
        val.Rows.Single(r => r.RowNumber == 2).ResolvedServiceVariantId.Should().Be(rslNew.Id);
        val.Rows.Single(r => r.RowNumber == 2).ResolvedTransactionType.Should().Be("New");

        val.Rows.Single(r => r.RowNumber == 3).Status.Should().Be("Valid");
        val.Rows.Single(r => r.RowNumber == 3).ResolvedServiceVariantId.Should().Be(rslRenewal.Id);
        val.Rows.Single(r => r.RowNumber == 3).ResolvedTransactionType.Should().Be("Renewal");

        val.Rows.Single(r => r.RowNumber == 4).Status.Should().Be("Error");
        val.Rows.Single(r => r.RowNumber == 4).Errors.Should().Contain(e => e.Contains("Previous License No.", StringComparison.OrdinalIgnoreCase));

        val.Rows.Single(r => r.RowNumber == 5).Status.Should().Be("Error");
        val.Rows.Single(r => r.RowNumber == 5).Errors.Should().Contain(e => e.Contains("Service Variant is required", StringComparison.OrdinalIgnoreCase));

        val.Rows.Single(r => r.RowNumber == 6).Status.Should().Be("Error");
        val.Rows.Single(r => r.RowNumber == 6).Errors.Should().Contain(e => e.Contains("Unknown Service Variant", StringComparison.OrdinalIgnoreCase));

        // 3. Commit mixed-variant rows and verify distinct Applicant.ServiceVariantId persisted
        var commitRes = await commitHandler.Handle(
            new CommitLegacyImportCommand(
                TargetTenantId: tenantId,
                ServiceId: rslServiceId,
                ServiceVariantId: null,
                SourceSystem: "MS Access",
                BatchCode: "LEG-2026-MIX01",
                SkipDuplicates: true,
                ImportedByName: "Regional Admin R07",
                ImportedByUserId: null,
                IpAddress: "127.0.0.1",
                Rows: mixedRows),
            CancellationToken.None);

        commitRes.Succeeded.Should().BeTrue();
        commitRes.Data!.ImportedCount.Should().Be(2);
        commitRes.Data.FailedCount.Should().Be(3);

        var savedApplicants = await db.Applicants.Where(a => a.ServiceId == rslServiceId).ToListAsync();
        savedApplicants.Select(a => a.ServiceVariantId).Should().BeEquivalentTo(new Guid?[] { rslNew.Id, rslRenewal.Id });

        var anaDetail = await db.ApplicantDetails.SingleAsync(d => d.FirstName == "Ana");
        anaDetail.BarangayId.Should().Be(barangayId);
        anaDetail.ZipCode.Should().Be("6000");
        anaDetail.Address.Should().Be("456 MJ Cuenco Ave, Brgy. Mabolo, Cebu City, Cebu, Region VII (Central Visayas), 6000");

        // 4. Single-variant service auto-defaults when Service Variant cell is left blank
        var singleValRes = await validateHandler.Handle(
            new ValidateLegacyImportCommand(
                tenantId,
                singleSvcId,
                null,
                "MS Access",
                new List<LegacyImportRowInputDto>
                {
                    new()
                    {
                        RowNumber = 2,
                        TransactionType = null,
                        ApplicantType = "Individual",
                        FirstName = "Faye",
                        LastName = "Santos",
                        FormNumber = "CERT-R07-001",
                        IssueDate = "2024-04-01"
                    }
                }),
            CancellationToken.None);

        singleValRes.Succeeded.Should().BeTrue();
        singleValRes.Data!.ValidCount.Should().Be(1);
        singleValRes.Data.Rows.Single().ResolvedServiceVariantId.Should().Be(singleVariant.Id);
    }

    [Fact]
    public async Task FormBuilderRulesValidation_EnforcesVariantOverridesFieldDependenciesConstraintsAndTabularBounds()
    {
        await using var db = CreateDb();

        var regionId = Guid.NewGuid();
        var tenantId = Guid.NewGuid();
        var region = new Region { Id = regionId, Code = "NCR", Name = "National Capital Region (NCR)" };
        var tenant = new Tenant { Id = tenantId, Code = "NTC-NCR", Name = "NTC NCR", RegionId = regionId, Region = region };
        db.Regions.Add(region);
        db.Tenants.Add(tenant);

        var licCat = new ServiceCategory { Id = Guid.NewGuid(), Name = "Licenses", Code = "LIC" };
        db.ServiceCategories.Add(licCat);

        var svcId = Guid.NewGuid();
        var svc = new Service { Id = svcId, Code = "RSL-FB", Name = "Form Builder Parity License", ServiceCategoryId = licCat.Id, ServiceCategory = licCat };
        var varNew = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = svcId, Description = "New", Type = ServiceVariantType.New };
        var varMod = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = svcId, Description = "Modification", Type = ServiceVariantType.Modification };
        db.Services.Add(svc);
        db.ServiceVariants.AddRange(varNew, varMod);

        var modTypeFieldId = Guid.NewGuid();
        var newFreqFieldId = Guid.NewGuid();
        var powerWattsFieldId = Guid.NewGuid();
        var callSignPatternFieldId = Guid.NewGuid();
        var equipFieldId = Guid.NewGuid();
        var modOnlyCustomFieldId = Guid.NewGuid();

        var baseFormId = Guid.NewGuid();
        db.Forms.Add(new Form
        {
            Id = baseFormId,
            ServiceId = svcId,
            Key = "rsl_fb_base",
            Name = "Base Form",
            Version = "1.0",
            IsActive = true,
            Sections = new List<FormSection>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    FormId = baseFormId,
                    Key = "tech_details",
                    Title = "Technical Details",
                    OrderIndex = 0,
                    SectionFields = new List<SectionField>
                    {
                        new()
                        {
                            Id = Guid.NewGuid(),
                            FieldId = modTypeFieldId,
                            IsRequired = false,
                            OrderIndex = 0,
                            Field = new Field
                            {
                                Id = modTypeFieldId,
                                FieldType = "dropdown",
                                Label = "Modification Type",
                                ValidationRules = "{\"options\":[\"Change of Frequency\",\"Change of Location\"],\"variantOverrides\":{\"Modification\":{\"required\":true}}}"
                            }
                        },
                        new()
                        {
                            Id = Guid.NewGuid(),
                            FieldId = newFreqFieldId,
                            IsRequired = true,
                            OrderIndex = 1,
                            VisibilityCondition = $"{{\"fieldDependencies\":[{{\"fieldId\":\"{modTypeFieldId}\",\"operator\":\"equals\",\"value\":\"Change of Frequency\"}}]}}",
                            Field = new Field
                            {
                                Id = newFreqFieldId,
                                FieldType = "text",
                                Label = "New Frequency"
                            }
                        },
                        new()
                        {
                            Id = Guid.NewGuid(),
                            FieldId = powerWattsFieldId,
                            IsRequired = true,
                            OrderIndex = 2,
                            Field = new Field
                            {
                                Id = powerWattsFieldId,
                                FieldType = "number",
                                Label = "Power Output (W)",
                                ValidationRules = "{\"min\":1,\"max\":100}"
                            }
                        },
                        new()
                        {
                            Id = Guid.NewGuid(),
                            FieldId = callSignPatternFieldId,
                            IsRequired = true,
                            OrderIndex = 3,
                            Field = new Field
                            {
                                Id = callSignPatternFieldId,
                                FieldType = "text",
                                Label = "Call Sign",
                                ValidationRules = "{\"minLength\":4,\"maxLength\":8,\"pattern\":\"^[A-Z0-9]+$\"}"
                            }
                        },
                        new()
                        {
                            Id = Guid.NewGuid(),
                            FieldId = equipFieldId,
                            IsRequired = true,
                            OrderIndex = 4,
                            Field = new Field
                            {
                                Id = equipFieldId,
                                FieldType = "repeater",
                                Label = "Transceivers",
                                ValidationRules = "{\"minRows\":1,\"maxRows\":2,\"repeaterColumns\":[{\"key\":\"band\",\"label\":\"Band\",\"type\":\"dropdown\",\"required\":true,\"options\":[\"VHF\",\"UHF\"]},{\"key\":\"watts\",\"label\":\"Watts\",\"type\":\"number\",\"required\":true}]}"
                            }
                        }
                    }
                }
            }
        });

        // Also seed a variant-specific active custom form for Modification with an extra required field
        var modCustomFormId = Guid.NewGuid();
        db.Forms.Add(new Form
        {
            Id = modCustomFormId,
            ServiceId = svcId,
            ServiceVariantId = varMod.Id,
            BaseFormId = baseFormId,
            Key = "rsl_fb_mod",
            Name = "Modification Custom Form",
            Version = "1.0",
            IsActive = true,
            Sections = new List<FormSection>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    FormId = modCustomFormId,
                    Key = "mod_extra",
                    Title = "Modification Particulars",
                    OrderIndex = 0,
                    SectionFields = new List<SectionField>
                    {
                        new()
                        {
                            Id = Guid.NewGuid(),
                            FieldId = modOnlyCustomFieldId,
                            IsRequired = true,
                            OrderIndex = 0,
                            Field = new Field { Id = modOnlyCustomFieldId, FieldType = "text", Label = "Reason for Modification" }
                        }
                    }
                }
            }
        });

        await db.SaveChangesAsync();

        var repo = new LegacyImportRepository(db, new FormRepository(db));
        var schemaHandler = new GetLegacyImportTemplateSchemaQueryHandler(repo);
        var validateHandler = new ValidateLegacyImportCommandHandler(repo);

        // 1. Service-level schema merges custom variant form field ("Reason for Modification") as optional on shared template
        var schemaRes = await schemaHandler.Handle(new GetLegacyImportTemplateSchemaQuery(tenantId, svcId, null), CancellationToken.None);
        schemaRes.Succeeded.Should().BeTrue();
        schemaRes.Data!.ScalarFields.Should().Contain(f => f.FieldId == modOnlyCustomFieldId && !f.IsRequired);

        var rows = new List<LegacyImportRowInputDto>
        {
            // Row 2: Valid "New" row (parent dependency "Change of Frequency" NOT active -> New Frequency NOT required)
            new()
            {
                RowNumber = 2,
                TransactionType = "New",
                ApplicantType = "Individual",
                FirstName = "Valid",
                LastName = "User",
                LicenseNumber = "LIC-FB-001",
                IssueDate = "2024-05-01",
                FormFieldValues = new Dictionary<string, string>
                {
                    [powerWattsFieldId.ToString()] = "25",
                    [callSignPatternFieldId.ToString()] = "DU1ABC"
                },
                TabularFieldRows = new Dictionary<string, List<Dictionary<string, string>>>
                {
                    [equipFieldId.ToString()] = new()
                    {
                        new() { ["band"] = "vhf", ["watts"] = "25" }
                    }
                }
            },
            // Row 3: Violates fieldDependencies (Change of Frequency -> missing New Frequency), min/max (150 > 100),
            // minLength & pattern ("ab!"), maxRows (3 > 2), invalid dropdown option ("HF"), non-numeric watts ("bad")
            new()
            {
                RowNumber = 3,
                TransactionType = "New",
                ApplicantType = "Individual",
                FirstName = "Invalid",
                LastName = "Constraints",
                LicenseNumber = "LIC-FB-002",
                IssueDate = "2024-05-02",
                FormFieldValues = new Dictionary<string, string>
                {
                    [modTypeFieldId.ToString()] = "Change of Frequency",
                    [powerWattsFieldId.ToString()] = "150",
                    [callSignPatternFieldId.ToString()] = "ab!"
                },
                TabularFieldRows = new Dictionary<string, List<Dictionary<string, string>>>
                {
                    [equipFieldId.ToString()] = new()
                    {
                        new() { ["band"] = "HF", ["watts"] = "bad" },
                        new() { ["band"] = "VHF", ["watts"] = "10" },
                        new() { ["band"] = "UHF", ["watts"] = "20" }
                    }
                }
            },
            // Row 4: "Modification" row missing variant custom form required field ("Reason for Modification")
            new()
            {
                RowNumber = 4,
                TransactionType = "Modification",
                ApplicantType = "Individual",
                FirstName = "Mod",
                LastName = "MissingReason",
                LicenseNumber = "LIC-FB-003",
                IssueDate = "2024-05-03",
                FormFieldValues = new Dictionary<string, string>()
            },
            // Row 5: Invalid dropdown option on scalar field ("Unknown Option")
            new()
            {
                RowNumber = 5,
                TransactionType = "New",
                ApplicantType = "Individual",
                FirstName = "Bad",
                LastName = "Option",
                LicenseNumber = "LIC-FB-004",
                IssueDate = "2024-05-04",
                FormFieldValues = new Dictionary<string, string>
                {
                    [modTypeFieldId.ToString()] = "Unknown Option",
                    [powerWattsFieldId.ToString()] = "50",
                    [callSignPatternFieldId.ToString()] = "DU1XYZ"
                },
                TabularFieldRows = new Dictionary<string, List<Dictionary<string, string>>>
                {
                    [equipFieldId.ToString()] = new()
                    {
                        new() { ["band"] = "UHF", ["watts"] = "50" }
                    }
                }
            }
        };

        var valRes = await validateHandler.Handle(
            new ValidateLegacyImportCommand(tenantId, svcId, null, "MS Access", rows),
            CancellationToken.None);

        valRes.Succeeded.Should().BeTrue();
        var data = valRes.Data!;
        data.ValidCount.Should().Be(1);
        data.ErrorCount.Should().Be(3);

        data.Rows.Single(r => r.RowNumber == 2).Status.Should().Be("Valid");

        var r3Errors = data.Rows.Single(r => r.RowNumber == 3).Errors;
        r3Errors.Should().Contain(e => e.Contains("New Frequency is required", StringComparison.OrdinalIgnoreCase));
        r3Errors.Should().Contain(e => e.Contains("at most 100", StringComparison.OrdinalIgnoreCase));
        r3Errors.Should().Contain(e => e.Contains("at least 4 characters", StringComparison.OrdinalIgnoreCase));
        r3Errors.Should().Contain(e => e.Contains("required format", StringComparison.OrdinalIgnoreCase));
        r3Errors.Should().Contain(e => e.Contains("at most 2 row", StringComparison.OrdinalIgnoreCase));
        r3Errors.Should().Contain(e => e.Contains("'HF' is not a valid option", StringComparison.OrdinalIgnoreCase));
        r3Errors.Should().Contain(e => e.Contains("'bad' must be a valid number", StringComparison.OrdinalIgnoreCase));

        var r4Errors = data.Rows.Single(r => r.RowNumber == 4).Errors;
        r4Errors.Should().Contain(e => e.Contains("Reason for Modification is required", StringComparison.OrdinalIgnoreCase));

        var r5Errors = data.Rows.Single(r => r.RowNumber == 5).Errors;
        r5Errors.Should().Contain(e => e.Contains("'Unknown Option' is not a valid option", StringComparison.OrdinalIgnoreCase));
    }
}
