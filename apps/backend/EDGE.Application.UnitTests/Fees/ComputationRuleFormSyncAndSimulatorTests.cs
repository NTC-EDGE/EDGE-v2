using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Fees.Calculations;
using EDGE.Application.Fees.Calculations.Strategies;
using EDGE.Application.Fees.ComputationRules;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using Moq;
using Xunit;

namespace EDGE.Application.UnitTests.Fees;

public class ComputationRuleFormSyncAndSimulatorTests
{
    private static Form BuildFormWithOptions(
        Guid formId,
        Guid serviceId,
        Guid dropdownFieldId,
        Guid repeaterFieldId,
        string version,
        string dropdownOptionValue,
        string repeaterStationClassOption)
    {
        var dropdownField = new Field
        {
            Id = dropdownFieldId,
            Label = "Application Scope",
            FieldType = "select",
            ValidationRules = JsonSerializer.Serialize(new
            {
                options = new[]
                {
                    new { id = "opt-scope-1", label = dropdownOptionValue, value = dropdownOptionValue },
                    new { id = "opt-scope-2", label = "Technical", value = "Technical" }
                }
            })
        };

        var repeaterField = new Field
        {
            Id = repeaterFieldId,
            Label = "Particulars",
            FieldType = "repeater",
            ValidationRules = JsonSerializer.Serialize(new
            {
                repeaterColumns = new object[]
                {
                    new
                    {
                        id = "col-sc",
                        key = "stationClass",
                        label = "Station Class",
                        type = "select",
                        options = new[]
                        {
                            new { id = "opt-sc-1", label = repeaterStationClassOption, value = repeaterStationClassOption },
                            new { id = "opt-sc-2", label = "FX", value = "FX" }
                        }
                    },
                    new { id = "col-units", key = "units", label = "Units", type = "number" }
                }
            })
        };

        return new Form
        {
            Id = formId,
            ServiceId = serviceId,
            Name = "NTC 1-11",
            Version = version,
            IsActive = true,
            Sections = new List<FormSection>
            {
                new FormSection
                {
                    Id = Guid.NewGuid(),
                    Key = "particulars",
                    Title = "Particulars",
                    OrderIndex = 1,
                    SectionFields = new List<SectionField>
                    {
                        new SectionField { FieldId = dropdownFieldId, Field = dropdownField, OrderIndex = 1 },
                        new SectionField { FieldId = repeaterFieldId, Field = repeaterField, OrderIndex = 2 }
                    }
                }
            }
        };
    }

    [Fact]
    public async Task SyncAfterFormChange_CascadesOptionRename_AndRelinksActivatedFormVersion()
    {
        var serviceId = Guid.NewGuid();
        var variantId = Guid.NewGuid();
        var v1FormId = Guid.NewGuid();
        var v2FormId = Guid.NewGuid();
        var dropdownFieldId = Guid.NewGuid();
        var repeaterFieldId = Guid.NewGuid();

        var variant = new ServiceVariant
        {
            Id = variantId,
            ServiceId = serviceId,
            Type = ServiceVariantType.Modification,
            Description = "FLM Modification"
        };

        var formV1 = BuildFormWithOptions(v1FormId, serviceId, dropdownFieldId, repeaterFieldId, "1.0", "Administrative", "ML");
        var formV2 = BuildFormWithOptions(v2FormId, serviceId, dropdownFieldId, repeaterFieldId, "2.0", "Administrative Only", "Mobile Land");

        var rule = new ServiceVariantComputationRule
        {
            Id = Guid.NewGuid(),
            ServiceVariantId = variantId,
            FormId = v1FormId,
            RuleName = "Admin Mod ML Rule",
            Priority = 10,
            RuleMode = "Primary",
            ConditionsJson = JsonSerializer.Serialize(new
            {
                combinator = "AND",
                predicates = new object[]
                {
                    new { source = "field", fieldId = dropdownFieldId.ToString(), key = "Application Scope", @operator = "equals", value = "Administrative" },
                    new { source = "field", fieldId = repeaterFieldId.ToString(), columnKey = "stationClass", key = "Particulars", @operator = "equals", value = "ML" }
                }
            }),
            FormulaExpression = "FEERSL = MOD + DST",
            FeeRatesJson = "{\"MOD\":180,\"DST\":30}",
            IsActive = true
        };

        var currentForm = formV1;
        var formRepo = new Mock<IFormRepository>();
        formRepo.Setup(r => r.GetCanonicalServiceGroupIds(serviceId)).Returns(new[] { serviceId });
        formRepo.Setup(r => r.GetFormByServiceIdAsync(serviceId, variantId, null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(() => currentForm);

        var variantRepo = new Mock<IServiceVariantRepository>();
        variantRepo.Setup(r => r.GetByIdAsync(variantId, It.IsAny<CancellationToken>())).ReturnsAsync(variant);
        variantRepo.Setup(r => r.GetByServiceIdAsync(serviceId, It.IsAny<CancellationToken>())).ReturnsAsync(new List<ServiceVariant> { variant });

        var ruleRepo = new Mock<IServiceVariantComputationRuleRepository>();
        ruleRepo.Setup(r => r.GetByServiceVariantIdAsync(variantId, false, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ServiceVariantComputationRule> { rule });

        var uow = new Mock<IUnitOfWork>();
        uow.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>())).ReturnsAsync(1);

        var svc = new ComputationRuleFormSyncService(formRepo.Object, variantRepo.Object, ruleRepo.Object, uow.Object);

        // Capture before v2 activation/edit
        var snapshot = await svc.CaptureSnapshotAsync(serviceId, variantId);

        // Simulate Form Builder save + v2 activation
        currentForm = formV2;
        var summary = await svc.SyncAfterFormChangeAsync(serviceId, variantId, snapshot, isRevert: false);

        Assert.Equal(1, summary.RelinkedRulesCount);
        Assert.Equal(2, summary.CascadedOptionRenamesCount);
        Assert.Equal(v2FormId, rule.FormId);
        Assert.Contains("Administrative Only", rule.ConditionsJson);
        Assert.Contains("Mobile Land", rule.ConditionsJson);
        Assert.DoesNotContain("\"Administrative\"", rule.ConditionsJson);
        Assert.DoesNotContain("\"ML\"", rule.ConditionsJson);

        // Verify sync status is now clean (no Error/Warning issues)
        var status = svc.BuildSyncStatus(variant, formV2, new List<ServiceVariantComputationRule> { rule });
        Assert.DoesNotContain(status.Issues, i => i.Severity == "Error" || i.Severity == "Warning");
    }

    [Fact]
    public async Task SyncAfterFormChange_OnRevert_ClearsOrphanedVariantFormId()
    {
        var serviceId = Guid.NewGuid();
        var variantId = Guid.NewGuid();
        var customVariantFormId = Guid.NewGuid();
        var baseFormId = Guid.NewGuid();

        var variant = new ServiceVariant { Id = variantId, ServiceId = serviceId, Type = ServiceVariantType.New };
        var baseForm = new Form { Id = baseFormId, ServiceId = serviceId, Version = "1.0", IsActive = true, Sections = new List<FormSection>() };
        var rule = new ServiceVariantComputationRule
        {
            Id = Guid.NewGuid(),
            ServiceVariantId = variantId,
            FormId = customVariantFormId,
            RuleName = "Custom Variant Rule",
            ConditionsJson = "{}",
            FormulaExpression = "FEE = LF + DST",
            FeeRatesJson = "{\"LF\":480,\"DST\":30}",
            IsActive = true
        };

        var formRepo = new Mock<IFormRepository>();
        formRepo.Setup(r => r.GetFormByServiceIdAsync(serviceId, variantId, null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(baseForm);
        var variantRepo = new Mock<IServiceVariantRepository>();
        variantRepo.Setup(r => r.GetByIdAsync(variantId, It.IsAny<CancellationToken>())).ReturnsAsync(variant);
        var ruleRepo = new Mock<IServiceVariantComputationRuleRepository>();
        ruleRepo.Setup(r => r.GetByServiceVariantIdAsync(variantId, false, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ServiceVariantComputationRule> { rule });
        var uow = new Mock<IUnitOfWork>();

        var svc = new ComputationRuleFormSyncService(formRepo.Object, variantRepo.Object, ruleRepo.Object, uow.Object);
        var summary = await svc.SyncAfterFormChangeAsync(serviceId, variantId, beforeSnapshot: null, isRevert: true);

        Assert.Equal(1, summary.RelinkedRulesCount);
        Assert.Null(rule.FormId);
    }

    [Fact]
    public void BuildSyncStatus_DetectsMissingField_MissingOption_AndUnmappedOption()
    {
        var serviceId = Guid.NewGuid();
        var variantId = Guid.NewGuid();
        var formId = Guid.NewGuid();
        var activeFieldId = Guid.NewGuid();
        var deletedFieldId = Guid.NewGuid();
        var repeaterFieldId = Guid.NewGuid();

        var variant = new ServiceVariant { Id = variantId, ServiceId = serviceId, Type = ServiceVariantType.New };
        var form = BuildFormWithOptions(formId, serviceId, activeFieldId, repeaterFieldId, "1.0", "Administrative", "ML");

        var brokenRule = new ServiceVariantComputationRule
        {
            Id = Guid.NewGuid(),
            ServiceVariantId = variantId,
            FormId = formId,
            RuleName = "Drifted Rule",
            ConditionsJson = JsonSerializer.Serialize(new
            {
                combinator = "AND",
                predicates = new object[]
                {
                    new { source = "field", fieldId = deletedFieldId.ToString(), key = "Old Field", @operator = "equals", value = "Foo" },
                    new { source = "field", fieldId = activeFieldId.ToString(), key = "Application Scope", @operator = "equals", value = "RemovedOption" }
                }
            }),
            FormulaExpression = "FEE = LF + DST",
            FeeRatesJson = "{\"LF\":480,\"DST\":30}",
            IsActive = true
        };

        var svc = new ComputationRuleFormSyncService(
            new Mock<IFormRepository>().Object,
            new Mock<IServiceVariantRepository>().Object,
            new Mock<IServiceVariantComputationRuleRepository>().Object,
            new Mock<IUnitOfWork>().Object);

        var status = svc.BuildSyncStatus(variant, form, new List<ServiceVariantComputationRule> { brokenRule });

        Assert.Equal("Error", status.Status);
        Assert.Contains(status.Issues, i => i.Code == "MissingField" && i.FieldId == deletedFieldId);
        Assert.Contains(status.Issues, i => i.Code == "MissingOption" && i.ReferencedValue == "RemovedOption");
        Assert.Contains(status.Issues, i => i.Code == "UnmappedOption" && i.FieldId == activeFieldId);
    }

    [Fact]
    public void ConditionalRuleEvaluator_MatchesRepeaterColumnPredicate()
    {
        var repeaterFieldId = Guid.NewGuid();
        var rule = new ServiceVariantComputationRule
        {
            Id = Guid.NewGuid(),
            ServiceVariantId = Guid.NewGuid(),
            RuleName = "Repeater Custom Class Rule",
            Priority = 5,
            RuleMode = "Primary",
            ConditionsJson = JsonSerializer.Serialize(new
            {
                combinator = "AND",
                predicates = new object[]
                {
                    new
                    {
                        source = "field",
                        fieldId = repeaterFieldId.ToString(),
                        columnKey = "stationClass",
                        @operator = "equals",
                        value = "RT"
                    }
                }
            }),
            FormulaExpression = "FEERSL = CPF + (LF)(YR) + DST",
            FeeRatesJson = "{\"CPF\":600,\"LF\":1320,\"DST\":30}",
            IsActive = true
        };

        var repeaterJson = JsonSerializer.Serialize(new[]
        {
            new { stationClass = "RT", units = "1" }
        });

        var req = new FeeCalculationRequest(
            Activity: "Licenses",
            ApplicationType: "New",
            ValidityYears: 2,
            NoOfUnits: 1,
            TechnicalContext: new ExtractedTechnicalContext(
                RawFieldValuesById: new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                {
                    [repeaterFieldId.ToString()] = repeaterJson
                }
            ),
            ComputationRules: new List<ServiceVariantComputationRule> { rule }
        );

        var eval = ConditionalComputationRuleEvaluator.Evaluate(req);

        Assert.NotNull(eval);
        Assert.Equal("Repeater Custom Class Rule", eval!.MatchedRuleName);
        Assert.Equal(600m + (1320m * 2m) + 30m, eval.Result.TotalAmount);
    }

    [Fact]
    public async Task SimulateVariantComputation_UsesClientFormPipeline_IgnoresHiddenBranch_AndMatchesCustomOption()
    {
        var serviceId = Guid.NewGuid();
        var variantId = Guid.NewGuid();
        var formId = Guid.NewGuid();
        var branchTriggerFieldId = Guid.NewGuid();
        var activeBranchFieldId = Guid.NewGuid();
        var hiddenBranchFieldId = Guid.NewGuid();

        var service = new Service
        {
            Id = serviceId,
            Name = "Fixed & Land Mobile Radio Station License",
            Code = "NTC-1-11",
            ServiceCategory = new ServiceCategory { Name = "Licenses", Type = ServiceCategoryType.License }
        };

        var variant = new ServiceVariant
        {
            Id = variantId,
            ServiceId = serviceId,
            Service = service,
            Type = ServiceVariantType.New,
            Description = "FLM New",
            IsIndividual = true
        };

        var triggerField = new Field { Id = branchTriggerFieldId, Label = "Service Mode", FieldType = "select" };
        var activeField = new Field { Id = activeBranchFieldId, Label = "Custom Tier", FieldType = "select" };
        var hiddenField = new Field { Id = hiddenBranchFieldId, Label = "Hidden Branch Tier", FieldType = "select" };

        var form = new Form
        {
            Id = formId,
            ServiceId = serviceId,
            Name = "NTC 1-11",
            Version = "1.0",
            IsActive = true,
            Sections = new List<FormSection>
            {
                new FormSection
                {
                    Id = Guid.NewGuid(),
                    Key = "main",
                    Title = "Main",
                    OrderIndex = 1,
                    SectionFields = new List<SectionField>
                    {
                        new SectionField { FieldId = branchTriggerFieldId, Field = triggerField, OrderIndex = 1 },
                        new SectionField
                        {
                            FieldId = activeBranchFieldId,
                            Field = activeField,
                            OrderIndex = 2,
                            VisibilityCondition = JsonSerializer.Serialize(new
                            {
                                fieldDependencies = new[] { new { fieldId = branchTriggerFieldId.ToString(), @operator = "equals", value = "Option 1" } }
                            })
                        },
                        new SectionField
                        {
                            FieldId = hiddenBranchFieldId,
                            Field = hiddenField,
                            OrderIndex = 3,
                            VisibilityCondition = JsonSerializer.Serialize(new
                            {
                                fieldDependencies = new[] { new { fieldId = branchTriggerFieldId.ToString(), @operator = "equals", value = "Option 2" } }
                            })
                        }
                    }
                }
            }
        };

        var hiddenRule = new ServiceVariantComputationRule
        {
            Id = Guid.NewGuid(),
            ServiceVariantId = variantId,
            RuleName = "Hidden Branch High Fee",
            Priority = 1,
            RuleMode = "Primary",
            ConditionsJson = JsonSerializer.Serialize(new
            {
                combinator = "AND",
                predicates = new[]
                {
                    new { source = "field", fieldId = hiddenBranchFieldId.ToString(), @operator = "equals", value = "Enterprise" }
                }
            }),
            FormulaExpression = "FEE = LF + DST",
            FeeRatesJson = "{\"LF\":9999,\"DST\":30}",
            IsActive = true
        };

        var activeRule = new ServiceVariantComputationRule
        {
            Id = Guid.NewGuid(),
            ServiceVariantId = variantId,
            RuleName = "Option 1 Standard Fee",
            Priority = 5,
            RuleMode = "Primary",
            ConditionsJson = JsonSerializer.Serialize(new
            {
                combinator = "AND",
                predicates = new[]
                {
                    new { source = "field", fieldId = activeBranchFieldId.ToString(), @operator = "equals", value = "Standard" }
                }
            }),
            FormulaExpression = "FEE = LF + DST",
            FeeRatesJson = "{\"LF\":500,\"DST\":30}",
            IsActive = true
        };

        var engine = new FeeCalculationEngine(new IFeeCalculationStrategy[]
        {
            new LicenseFeeCalculationStrategy(),
            new DefaultFeeCalculationStrategy()
        });

        var formRepo = new Mock<IFormRepository>();
        formRepo.Setup(r => r.GetFormByServiceIdAsync(serviceId, variantId, null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(form);

        var variantRepo = new Mock<IServiceVariantRepository>();
        variantRepo.Setup(r => r.GetByIdAsync(variantId, It.IsAny<CancellationToken>())).ReturnsAsync(variant);

        var ruleRepo = new Mock<IServiceVariantComputationRuleRepository>();
        ruleRepo.Setup(r => r.GetByServiceVariantIdAsync(variantId, true, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ServiceVariantComputationRule> { hiddenRule, activeRule });

        var appFeeService = new ApplicationFeeComputationService(
            calculationEngine: engine,
            formRepository: formRepo.Object,
            computationRuleRepository: ruleRepo.Object);

        var handler = new SimulateVariantComputationCommandHandler(
            engine: engine,
            variantRepo: variantRepo.Object,
            ruleRepo: ruleRepo.Object,
            variantFeeRepo: new Mock<IServiceVariantFeeRepository>().Object,
            elementFeeRepo: new Mock<IServiceVariantElementFeeRepository>().Object,
            formulaRepo: new Mock<IServiceVariantFormulaRepository>().Object,
            formRepo: formRepo.Object,
            applicationFeeComputationService: appFeeService);

        // Even if a stale value for hiddenBranchFieldId is submitted, Option 1 hides that branch so activeRule MUST win!
        var cmd = new SimulateVariantComputationCommand(
            ServiceVariantId: variantId,
            FieldValuesById: new Dictionary<string, string>
            {
                [branchTriggerFieldId.ToString()] = "Option 1",
                [activeBranchFieldId.ToString()] = "Standard",
                [hiddenBranchFieldId.ToString()] = "Enterprise"
            }
        );

        var res = await handler.Handle(cmd, CancellationToken.None);

        Assert.True(res.Succeeded);
        Assert.NotNull(res.Data);
        Assert.Equal("Option 1 Standard Fee", res.Data!.MatchedRuleName);
        Assert.Equal(530m, res.Data.TotalAmount);
        Assert.NotNull(res.Data.IgnoredHiddenFieldLabels);
        Assert.Contains("Hidden Branch Tier", res.Data.IgnoredHiddenFieldLabels!);
    }

    [Fact]
    public async Task GetComputationRuleVariantGroups_ReturnsPaginatedMetadata_AndForwardsFiltersToRepository()
    {
        var serviceId = Guid.NewGuid();
        var variantId1 = Guid.NewGuid();
        var variantId2 = Guid.NewGuid();

        var service = new Service { Id = serviceId, Name = "Fixed & Land Mobile", Code = "NTC-1-11" };
        var sv1 = new ServiceVariant { Id = variantId1, ServiceId = serviceId, Service = service, Type = ServiceVariantType.New, Description = "FLM New" };
        var sv2 = new ServiceVariant { Id = variantId2, ServiceId = serviceId, Service = service, Type = ServiceVariantType.Renewal, Description = "FLM Renewal" };

        var pageRules = new List<ServiceVariantComputationRule>
        {
            new ServiceVariantComputationRule { Id = Guid.NewGuid(), ServiceVariantId = variantId1, ServiceVariant = sv1, RuleName = "R1", Priority = 10, FormulaExpression = "FEERSL = CPF + LF + DST", ApplySpectrumUserFee = true, IsActive = true },
            new ServiceVariantComputationRule { Id = Guid.NewGuid(), ServiceVariantId = variantId1, ServiceVariant = sv1, RuleName = "R2", Priority = 20, FormulaExpression = "FEERSL = LF + DST", IsActive = true },
            new ServiceVariantComputationRule { Id = Guid.NewGuid(), ServiceVariantId = variantId2, ServiceVariant = sv2, RuleName = "R3", Priority = 10, FormulaExpression = "FEERSL = LF + SUR + DST", ApplyLateRenewalSurcharge = true, IsActive = true },
        };

        var ruleRepo = new Mock<IServiceVariantComputationRuleRepository>();
        ruleRepo
            .Setup(r => r.GetPagedActiveByVariantAsync(serviceId, "New", "FLM", 2, 10, It.IsAny<CancellationToken>()))
            .ReturnsAsync((pageRules, 23));

        var handler = new GetComputationRuleVariantGroupsQueryHandler(ruleRepo.Object);
        var query = new GetComputationRuleVariantGroupsQuery(
            ServiceId: serviceId,
            ApplicationType: "New",
            PageNumber: 2,
            PageSize: 10,
            SearchTerm: "FLM");

        var response = await handler.Handle(query, CancellationToken.None);

        Assert.True(response.Succeeded);
        Assert.Equal(2, response.PageNumber);
        Assert.Equal(10, response.PageSize);
        Assert.Equal(23, response.TotalCount);
        Assert.Equal(3, response.TotalPages);
        Assert.True(response.HasPreviousPage);
        Assert.True(response.HasNextPage);
        Assert.Equal(2, response.Data.Count);
        Assert.Equal(2, response.Data.First(g => g.ServiceVariantId == variantId1).ActiveRuleCount);
        Assert.True(response.Data.First(g => g.ServiceVariantId == variantId1).HasSpectrumUserFee);
        Assert.True(response.Data.First(g => g.ServiceVariantId == variantId2).HasLateRenewalSurcharge);
    }

    [Fact]
    public async Task GetVariantComputationRules_PaginatesRulesSlice_WhenPageParamsProvided()
    {
        var variantId = Guid.NewGuid();
        var serviceId = Guid.NewGuid();
        var variant = new ServiceVariant { Id = variantId, ServiceId = serviceId, Type = ServiceVariantType.New, Description = "FLM New" };

        var pageSlice = Enumerable.Range(1, 10)
            .Select(i => new ServiceVariantComputationRule
            {
                Id = Guid.NewGuid(),
                ServiceVariantId = variantId,
                RuleName = $"Rule {i}",
                Priority = i * 10,
                FormulaExpression = "FEE = LF + DST",
                FeeRatesJson = "{\"LF\":480,\"DST\":30}",
                ConditionsJson = "{}",
                IsActive = true
            })
            .ToList();

        var ruleRepo = new Mock<IServiceVariantComputationRuleRepository>();
        ruleRepo.Setup(r => r.GetPagedByServiceVariantIdAsync(variantId, 1, 10, It.IsAny<CancellationToken>()))
            .ReturnsAsync((pageSlice, 18));
        ruleRepo.Setup(r => r.GetByServiceVariantIdAsync(variantId, true, It.IsAny<CancellationToken>()))
            .ReturnsAsync(pageSlice);

        var variantRepo = new Mock<IServiceVariantRepository>();
        variantRepo.Setup(r => r.GetByIdAsync(variantId, It.IsAny<CancellationToken>())).ReturnsAsync(variant);

        var formRepo = new Mock<IFormRepository>();
        formRepo.Setup(r => r.GetFormByServiceIdAsync(serviceId, variantId, null, It.IsAny<CancellationToken>()))
            .ReturnsAsync((Form?)null);

        var handler = new GetVariantComputationRulesQueryHandler(ruleRepo.Object, variantRepo.Object, formRepo.Object);
        var res = await handler.Handle(new GetVariantComputationRulesQuery(variantId, PageNumber: 1, PageSize: 10), CancellationToken.None);

        Assert.True(res.Succeeded);
        Assert.NotNull(res.Data);
        Assert.Equal(10, res.Data!.Rules.Count);
        Assert.Equal(18, res.Data.RulesTotalCount);
        Assert.Equal(1, res.Data.RulesPageNumber);
        Assert.Equal(10, res.Data.RulesPageSize);
        Assert.Equal(2, res.Data.RulesTotalPages);
    }

    [Fact]
    public void ComputationRulePaginationValidators_RejectInvalidPageBounds()
    {
        var groupsValidator = new GetComputationRuleVariantGroupsQueryValidator();
        Assert.False(groupsValidator.Validate(new GetComputationRuleVariantGroupsQuery(PageNumber: 0, PageSize: 10)).IsValid);
        Assert.False(groupsValidator.Validate(new GetComputationRuleVariantGroupsQuery(PageNumber: 1, PageSize: 0)).IsValid);
        Assert.False(groupsValidator.Validate(new GetComputationRuleVariantGroupsQuery(PageNumber: 1, PageSize: 150)).IsValid);
        Assert.True(groupsValidator.Validate(new GetComputationRuleVariantGroupsQuery(PageNumber: 1, PageSize: 10)).IsValid);

        var rulesValidator = new GetVariantComputationRulesQueryValidator();
        Assert.False(rulesValidator.Validate(new GetVariantComputationRulesQuery(Guid.NewGuid(), PageNumber: 0, PageSize: 10)).IsValid);
        Assert.False(rulesValidator.Validate(new GetVariantComputationRulesQuery(Guid.NewGuid(), PageNumber: 1, PageSize: 200)).IsValid);
        Assert.True(rulesValidator.Validate(new GetVariantComputationRulesQuery(Guid.NewGuid(), PageNumber: 2, PageSize: 25)).IsValid);
    }

    [Fact]
    public void ApplyOptionRenamesToConditions_CascadesRenamesToFieldKeyOnlyPredicates()
    {
        var fieldId = Guid.NewGuid();
        var before = new Dictionary<Guid, FormFieldSnapshotEntry>
        {
            [fieldId] = new FormFieldSnapshotEntry(
                FieldId: fieldId,
                Label: "Station Class",
                FieldType: "select",
                Options: new List<ConnectedFieldOptionDto>
                {
                    new("opt-fixed", "Fixed", "Fixed"),
                    new("opt-mobile", "Mobile", "Mobile")
                },
                RepeaterColumnOptions: new Dictionary<string, List<ConnectedFieldOptionDto>>(StringComparer.OrdinalIgnoreCase),
                FieldKey: "station_class")
        };

        var after = new Dictionary<Guid, FormFieldSnapshotEntry>
        {
            [fieldId] = new FormFieldSnapshotEntry(
                FieldId: fieldId,
                Label: "Station Class",
                FieldType: "select",
                Options: new List<ConnectedFieldOptionDto>
                {
                    new("opt-fixed", "Fixed Station", "Fixed Station"),
                    new("opt-mobile", "Mobile", "Mobile")
                },
                RepeaterColumnOptions: new Dictionary<string, List<ConnectedFieldOptionDto>>(StringComparer.OrdinalIgnoreCase),
                FieldKey: "station_class")
        };

        var renameMap = ComputationRuleFormSyncService.ComputeOptionRenames(before, after);

        // Key-only predicate (no fieldId GUID!) must still receive the cascaded option rename
        var keyOnlyConditionsJson = "{\"combinator\":\"AND\",\"predicates\":[{\"source\":\"field\",\"fieldKey\":\"station_class\",\"operator\":\"equals\",\"value\":\"Fixed\"}]}";
        var (updatedJson, appliedCount) = ComputationRuleFormSyncService.ApplyOptionRenamesToConditions(keyOnlyConditionsJson, renameMap);

        Assert.Equal(1, appliedCount);
        Assert.NotNull(updatedJson);
        Assert.Contains("Fixed Station", updatedJson);
    }
}
