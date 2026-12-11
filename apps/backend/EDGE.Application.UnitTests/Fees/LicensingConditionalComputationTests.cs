using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using EDGE.Application.Fees.Calculations;
using EDGE.Application.Fees.Calculations.Strategies;
using EDGE.Application.Fees.Calculations.Strategies.Licenses;
using EDGE.Application.Fees.ComputationRules;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using Xunit;

namespace EDGE.Application.UnitTests.Fees;

public class LicensingConditionalComputationTests
{
    private static FeeCalculationEngine CreateEngine() => new(new IFeeCalculationStrategy[]
    {
        new LicenseFeeCalculationStrategy()
    });

    [Theory]
    [InlineData("P", 15, "Simplex", 0, 240, 240)]      // Portable Low Simplex (no CPF!)
    [InlineData("P", 50, "Duplex", 0, 480, 240)]       // Portable Med Duplex (no CPF!)
    [InlineData("ML", 50, "Duplex", 240, 720, 240)]    // Land Mobile Medium Duplex
    [InlineData("ML", 20, "Simplex", 240, 240, 240)]   // Land Mobile Low Simplex
    [InlineData("FB", 150, "Duplex", 240, 1440, 480)]  // Land Base High Duplex
    [InlineData("FX/FB", 50, "Simplex", 240, 600, 480)]// Dual FX/FB Medium Simplex
    [InlineData("FX", 25, "Simplex", 240, 360, 480)]   // Fixed Low Simplex (25W boundary)
    [InlineData("RT", 50, "Duplex", 600, 1320, 480)]   // Repeater
    public void FlmSubCalculator_ResolvesBareStationCodes_NumericWatts_AndOperationMode(
        string stationCode,
        decimal watts,
        string mode,
        decimal expectedCpf,
        decimal expectedLf,
        decimal expectedIf)
    {
        var engine = CreateEngine();
        var ctx = new ExtractedTechnicalContext(
            StationClassCode: stationCode,
            PowerWatts: watts,
            PowerTier: watts <= 25m ? "Low" : (watts <= 100m ? "Medium" : "High"),
            OperationMode: mode
        );

        var result = engine.Calculate(new FeeCalculationRequest(
            Activity: "LICENSES FOR GOVERNMENT AND PRIVATE RADIO STATIONS IN THE FIXED AND LAND MOBILE SERVICE",
            ApplicationType: "Radio Station License (New)",
            Element: stationCode,
            ValidityYears: 1,
            NoOfUnits: 1,
            NoOfChannels: 1,
            Category: ServiceCategoryType.License,
            TechnicalContext: ctx
        ));

        var cpf = result.LineItems.FirstOrDefault(li => li.ItemCode == FeeConstants.Codes.ConstructionPermit)?.Amount ?? 0m;
        var lf = result.LineItems.FirstOrDefault(li => li.ItemCode == FeeConstants.Codes.LicenseFee)?.Amount ?? 0m;
        var insp = result.LineItems.FirstOrDefault(li => li.ItemCode == FeeConstants.Codes.InspectionFee)?.Amount ?? 0m;

        Assert.Equal(expectedCpf, cpf);
        Assert.Equal(expectedLf, lf);
        Assert.Equal(expectedIf, insp);
        Assert.Equal(expectedCpf + expectedLf + expectedIf + 30m, result.TotalAmount);
    }

    [Fact]
    public void FlmModification_AdministrativeScope_OmitsCpf_WhileTechnicalScope_IncludesCpf()
    {
        var engine = CreateEngine();

        var techResult = engine.Calculate(new FeeCalculationRequest(
            Activity: "FLM",
            ApplicationType: "Radio Station License (Modification)",
            Element: "ML",
            Category: ServiceCategoryType.License,
            TechnicalContext: new ExtractedTechnicalContext(StationClassCode: "ML", ModificationScope: "Technical")
        ));
        Assert.Contains(techResult.LineItems, li => li.ItemCode == FeeConstants.Codes.ConstructionPermit && li.Amount == 240m);
        Assert.Equal(180m + 240m + 180m + 30m, techResult.TotalAmount);

        var adminResult = engine.Calculate(new FeeCalculationRequest(
            Activity: "FLM",
            ApplicationType: "Radio Station License (Modification)",
            Element: "ML",
            Category: ServiceCategoryType.License,
            TechnicalContext: new ExtractedTechnicalContext(StationClassCode: "ML", ModificationScope: "Administrative")
        ));
        Assert.DoesNotContain(adminResult.LineItems, li => li.ItemCode == FeeConstants.Codes.ConstructionPermit);
        Assert.Equal(180m + 180m + 30m, adminResult.TotalAmount);
    }

    [Theory]
    [InlineData("Radio Station License - Microwave (Modification)", "Technical", 360)]
    [InlineData("Radio Station License - VSAT (Modification)", "Technical", 360)]
    [InlineData("Radio Station License - Public Trunked (Modification)", "Technical", 360)]
    [InlineData("Radio Station License - BWA (Modification)", "Technical", 360)]
    [InlineData("Radio Station License - WDN (Modification)", "Technical", 360)]
    [InlineData("Radio Station License - Microwave (Modification)", "Administrative", 0)]
    public void OtherRadioSubCalculator_ComputesModificationForAllSubServices(
        string appType,
        string modScope,
        decimal expectedCpf)
    {
        var engine = CreateEngine();
        var result = engine.Calculate(new FeeCalculationRequest(
            Activity: "OTHER RADIO STATION LICENSES/SERVICES",
            ApplicationType: appType,
            ValidityYears: 1,
            NoOfUnits: 1,
            NoOfChannels: 1,
            Category: ServiceCategoryType.License,
            TechnicalContext: new ExtractedTechnicalContext(ModificationScope: modScope)
        ));

        Assert.Contains(result.LineItems, li => li.ItemCode == FeeConstants.Codes.FilingFee && li.Amount == 180m);
        Assert.Contains(result.LineItems, li => li.ItemCode == FeeConstants.Codes.Modification && li.Amount == 180m);
        Assert.DoesNotContain(result.LineItems, li => li.ItemCode == FeeConstants.Codes.LicenseFee);

        var actualCpf = result.LineItems.FirstOrDefault(li => li.ItemCode == FeeConstants.Codes.ConstructionPermit)?.Amount ?? 0m;
        Assert.Equal(expectedCpf, actualCpf);
    }

    [Fact]
    public void OtherRadioSubCalculator_HandlesWdnNewWithCpf()
    {
        var calc = new OtherRadioStationLicenseSubCalculator();
        Assert.True(calc.CanHandle("Licenses", "Radio Station License - WDN (New)"));

        var engine = CreateEngine();
        var result = engine.Calculate(new FeeCalculationRequest(
            Activity: "Licenses",
            ApplicationType: "Radio Station License - WDN (New)",
            ValidityYears: 1,
            NoOfUnits: 1,
            NoOfChannels: 1,
            Category: ServiceCategoryType.License
        ));

        Assert.Contains(result.LineItems, li => li.ItemCode == FeeConstants.Codes.ConstructionPermit && li.Amount == 360m);
        Assert.Contains(result.LineItems, li => li.ItemCode == FeeConstants.Codes.LicenseFee && li.Amount == 480m);
        Assert.Contains(result.LineItems, li => li.ItemCode == FeeConstants.Codes.InspectionFee && li.Amount == 480m);
        Assert.Equal(360m + 480m + 480m + 30m, result.TotalAmount);
    }

    [Fact]
    public void MaritimePublicCoastal_ResolvesSeparateTransmissionModeAndNumericPowerWatts()
    {
        var engine = CreateEngine();
        var result = engine.Calculate(new FeeCalculationRequest(
            Activity: "LICENSE IN THE MARITIME SERVICE",
            ApplicationType: "Public Coastal Station License (New)",
            ValidityYears: 1,
            NoOfUnits: 1,
            Category: ServiceCategoryType.License,
            TechnicalContext: new ExtractedTechnicalContext(
                TransmissionMode: "HF Telephony",
                PowerWatts: 60m,
                PowerTier: "Medium"
            )
        ));

        Assert.Contains(result.LineItems, li => li.ItemCode == FeeConstants.Codes.ConstructionPermit && li.Amount == 480m);
        Assert.Contains(result.LineItems, li => li.ItemCode == FeeConstants.Codes.LicenseFee && li.Amount == 1080m);
        Assert.Contains(result.LineItems, li => li.ItemCode == FeeConstants.Codes.InspectionFee && li.Amount == 720m);
        Assert.Equal(480m + 1080m + 720m + 30m, result.TotalAmount);
    }

    [Fact]
    public void FormConditionRuntimeEvaluator_IgnoresValuesInHiddenDropdownBranches()
    {
        var parentFieldId = Guid.NewGuid();
        var activeBranchFieldId = Guid.NewGuid();
        var hiddenBranchFieldId = Guid.NewGuid();

        var form = new Form
        {
            Id = Guid.NewGuid(),
            Sections = new List<FormSection>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    Key = "main",
                    Title = "Main",
                    SectionFields = new List<SectionField>
                    {
                        new() { FieldId = parentFieldId, Field = new Field { Id = parentFieldId, Label = "Mode Selector", FieldType = "select" } },
                        new()
                        {
                            FieldId = activeBranchFieldId,
                            VisibilityCondition = $"{{\"fieldDependencies\":[{{\"fieldId\":\"{parentFieldId}\",\"operator\":\"equals\",\"value\":\"Simplex\"}}]}}",
                            Field = new Field { Id = activeBranchFieldId, Label = "Power Output (watts)", FieldType = "number" }
                        },
                        new()
                        {
                            FieldId = hiddenBranchFieldId,
                            VisibilityCondition = $"{{\"fieldDependencies\":[{{\"fieldId\":\"{parentFieldId}\",\"operator\":\"equals\",\"value\":\"Duplex\"}}]}}",
                            Field = new Field { Id = hiddenBranchFieldId, Label = "Power Output (watts)", FieldType = "number" }
                        }
                    }
                }
            }
        };

        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            FormSubmissions = new List<FormSubmission>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    Form = form,
                    FieldValues = new List<FormFieldValue>
                    {
                        new() { FieldId = parentFieldId, Field = new Field { Id = parentFieldId, Label = "Mode Selector" }, Value = "Simplex" },
                        new() { FieldId = hiddenBranchFieldId, Field = new Field { Id = hiddenBranchFieldId, Label = "Power Output (watts)" }, Value = "250" },
                        new() { FieldId = activeBranchFieldId, Field = new Field { Id = activeBranchFieldId, Label = "Power Output (watts)" }, Value = "15" }
                    }
                }
            }
        };

        var extracted = ApplicationFeeInputExtractor.Extract(app, null, null, null, form);
        Assert.NotNull(extracted.TechnicalContext);
        Assert.Equal(15m, extracted.TechnicalContext!.PowerWatts);
        Assert.Equal("Low", extracted.TechnicalContext.PowerTier);
    }

    [Fact]
    public void ExtractMultiParticularGroups_SplitsNtc111ParticularsRepeaterAndCountsNestedEquipments()
    {
        var particularsFieldId = Guid.Parse("fd000000-0000-0000-0000-000000000340");
        var repeaterJson = "[" +
            "{\"stationClass\":\"FX\",\"powerOutput\":\"150\",\"configuration\":\"Simplex\",\"equipments\":[{\"freq\":\"144\",\"sn\":\"A1\"},{\"freq\":\"145\",\"sn\":\"A2\"}]}," +
            "{\"stationClass\":\"ML\",\"powerOutput\":\"50\",\"configuration\":\"Duplex\",\"equipments\":[{\"freq\":\"146\",\"sn\":\"B1\"},{\"freq\":\"147\",\"sn\":\"B2\"},{\"freq\":\"148\",\"sn\":\"B3\"}]}," +
            "{\"stationClass\":\"P\",\"powerOutput\":\"5\",\"configuration\":\"Simplex\",\"equipments\":[{\"freq\":\"149\",\"sn\":\"C1\"}]}" +
        "]";

        var service = new Service
        {
            Id = Guid.NewGuid(),
            Name = "FLM",
            ServiceCategory = new ServiceCategory { Type = ServiceCategoryType.License, Name = "Licenses" }
        };

        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            FormSubmissions = new List<FormSubmission>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    FieldValues = new List<FormFieldValue>
                    {
                        new()
                        {
                            FieldId = particularsFieldId,
                            Field = new Field { Id = particularsFieldId, Label = "Particulars", FieldType = "repeater" },
                            Value = repeaterJson
                        }
                    }
                }
            }
        };

        var groups = ApplicationFeeInputExtractor.ExtractMultiParticularGroups(app, null, service);
        Assert.Equal(3, groups.Count);
        Assert.Equal("FX", groups[0].TechnicalContext?.StationClassCode);
        Assert.Equal("High", groups[0].TechnicalContext?.PowerTier);
        Assert.Equal(2, groups[0].NoOfUnits);

        Assert.Equal("ML", groups[1].TechnicalContext?.StationClassCode);
        Assert.Equal("Medium", groups[1].TechnicalContext?.PowerTier);
        Assert.Equal("Duplex", groups[1].TechnicalContext?.OperationMode);
        Assert.Equal(3, groups[1].NoOfUnits);

        Assert.Equal("P", groups[2].TechnicalContext?.StationClassCode);
        Assert.Equal("Low", groups[2].TechnicalContext?.PowerTier);
        Assert.Equal(1, groups[2].NoOfUnits);
    }

    [Fact]
    public void ConditionalComputationRuleEvaluator_MatchesCustomFormFieldRuleAndStacksAddonRule()
    {
        var customFieldId = Guid.NewGuid();
        var variantId = Guid.NewGuid();
        var rules = new List<ServiceVariantComputationRule>
        {
            new()
            {
                Id = Guid.NewGuid(),
                ServiceVariantId = variantId,
                Priority = 10,
                RuleMode = "Primary",
                RuleName = "FLM ML Medium Duplex",
                ConditionsJson = "{\"combinator\":\"AND\",\"predicates\":[{\"source\":\"signal\",\"key\":\"stationClass\",\"operator\":\"equals\",\"value\":\"ML\"},{\"source\":\"signal\",\"key\":\"powerWatts\",\"operator\":\"between\",\"min\":25.01,\"max\":100},{\"source\":\"signal\",\"key\":\"operationMode\",\"operator\":\"equals\",\"value\":\"Duplex\"}]}",
                FormulaExpression = "FEERSL = (CPF)(UNIT) + (LF)(CH_UNIT)(YR) + (IF)(UNIT)(YR) + DST",
                FeeRatesJson = "{\"CPF\":240,\"LF\":720,\"IF\":240,\"DST\":30}",
                IsActive = true
            },
            new()
            {
                Id = Guid.NewGuid(),
                ServiceVariantId = variantId,
                Priority = 20,
                RuleMode = "Addon",
                RuleName = "Custom Field Filing Addon",
                ConditionsJson = $"{{\"combinator\":\"AND\",\"predicates\":[{{\"source\":\"field\",\"fieldId\":\"{customFieldId}\",\"operator\":\"equals\",\"value\":\"Expedited\"}}]}}",
                FormulaExpression = "FF",
                FeeRatesJson = "{\"FF\":180}",
                IsActive = true
            }
        };

        var engine = CreateEngine();
        var result = engine.Calculate(new FeeCalculationRequest(
            Activity: "FLM",
            ApplicationType: "Radio Station License (New)",
            ValidityYears: 2,
            NoOfUnits: 2,
            NoOfChannels: 1,
            Category: ServiceCategoryType.License,
            ServiceVariantId: variantId,
            ComputationRules: rules,
            TechnicalContext: new ExtractedTechnicalContext(
                StationClassCode: "ML",
                PowerWatts: 50m,
                PowerTier: "Medium",
                OperationMode: "Duplex",
                RawFieldValuesById: new Dictionary<string, string> { [customFieldId.ToString()] = "Expedited" }
            )
        ));

        Assert.Equal("FLM ML Medium Duplex", result.MatchedRuleName);
        // FF(180) + CPF(240*2=480) + LF(720*2*2=2880) + IF(240*2*2=960) + DST(30) = 4530
        Assert.Equal(4530m, result.TotalAmount);
    }

    [Fact]
    public async Task CreateComputationRuleCommandValidator_RejectsInvalidJsonOrMode()
    {
        var validator = new CreateComputationRuleCommandValidator();
        var invalid = new CreateComputationRuleCommand(
            ServiceVariantId: Guid.NewGuid(),
            FormId: null,
            RuleName: "Bad Rule",
            Description: null,
            Priority: 10,
            RuleMode: "InvalidMode",
            ConditionsJson: "not-json",
            FormulaExpression: "TOTAL = LF",
            FeeRatesJson: "{\"LF\": -50}",
            ApplyLateRenewalSurcharge: false,
            ApplySpectrumUserFee: false,
            IsActive: true
        );

        var res = await validator.ValidateAsync(invalid);
        Assert.False(res.IsValid);
        Assert.Contains(res.Errors, e => e.PropertyName == nameof(CreateComputationRuleCommand.RuleMode));
        Assert.Contains(res.Errors, e => e.PropertyName == nameof(CreateComputationRuleCommand.ConditionsJson));
        Assert.Contains(res.Errors, e => e.PropertyName == nameof(CreateComputationRuleCommand.FeeRatesJson));
    }
}
