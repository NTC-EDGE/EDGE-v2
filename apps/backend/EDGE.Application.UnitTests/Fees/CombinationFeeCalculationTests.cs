using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Fees.Calculations;
using EDGE.Application.Fees.Calculations.Strategies;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using FluentAssertions;
using Moq;

namespace EDGE.Application.UnitTests.Fees;

public class CombinationFeeCalculationTests
{
    private static FeeCalculationEngine CreateEngine() => new(new IFeeCalculationStrategy[]
    {
        new CertificateFeeCalculationStrategy(),
        new LicenseFeeCalculationStrategy(),
        new PermitFeeCalculationStrategy(),
        new ExamFeeCalculationStrategy(),
        new AccreditationFeeCalculationStrategy(),
        new RequestsAndComplaintsFeeCalculationStrategy(),
        new DefaultFeeCalculationStrategy()
    });

    private static Domain.Entities.Application BuildApplication(
        Service service,
        ServiceVariant primaryVariant,
        ServiceVariant? secondaryVariant,
        bool includeModification,
        bool includeDuplicate,
        Guid? tenantId = null,
        string? elementCode = null,
        int validityYears = 3)
    {
        var appId = Guid.NewGuid();
        var applicantId = Guid.NewGuid();
        var applicant = new Applicant
        {
            Id = applicantId,
            TenantId = tenantId ?? Guid.NewGuid(),
            ServiceId = service.Id,
            Service = service,
            ServiceVariantId = primaryVariant.Id,
            ServiceVariant = primaryVariant,
            SecondaryServiceVariantId = secondaryVariant?.Id,
            SecondaryServiceVariant = secondaryVariant,
            IncludeModification = includeModification,
            IncludeDuplicate = includeDuplicate
        };

        var fieldValues = new List<FormFieldValue>
        {
            new()
            {
                Field = new Field { Label = "No. of Years" },
                Value = validityYears.ToString()
            }
        };

        if (!string.IsNullOrWhiteSpace(elementCode))
        {
            fieldValues.Add(new FormFieldValue
            {
                Field = new Field { Label = "Type of Certificate" },
                Value = elementCode
            });
        }

        applicant.FormSubmission = new FormSubmission
        {
            Id = Guid.NewGuid(),
            ApplicationId = appId,
            ApplicantId = applicantId,
            FieldValues = fieldValues
        };

        return new Domain.Entities.Application
        {
            Id = appId,
            TenantId = applicant.TenantId,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new()
                {
                    ApplicationId = appId,
                    ApplicantId = applicantId,
                    SequenceOrder = 1,
                    Applicant = applicant
                }
            }
        };
    }

    [Fact]
    public async Task RocRenewalWithModification_StacksModificationFeeAndConsolidatesSingleDst()
    {
        var serviceId = Guid.NewGuid();
        var renewalVariant = new ServiceVariant
        {
            Id = Guid.NewGuid(),
            ServiceId = serviceId,
            Type = ServiceVariantType.Renewal,
            Description = "Commercial Radio Operator Certificate (Renewal)"
        };
        var modVariant = new ServiceVariant
        {
            Id = Guid.NewGuid(),
            ServiceId = serviceId,
            Type = ServiceVariantType.Modification,
            Description = "Commercial Radio Operator Certificate (Modification)"
        };
        var service = new Service
        {
            Id = serviceId,
            Code = "NTC_1_02",
            Name = "Radio Operator Certificate",
            ServiceCategory = new ServiceCategory { Type = ServiceCategoryType.Certificate, Name = "Radio Operator Certificates" },
            ServiceVariants = new List<ServiceVariant> { renewalVariant, modVariant }
        };

        var app = BuildApplication(service, renewalVariant, modVariant, includeModification: true, includeDuplicate: false, elementCode: "1RTG", validityYears: 3);
        var sut = new ApplicationFeeComputationService(CreateEngine());

        var outcome = await sut.ComputeForApplicationAsync(app, app.ApplicationApplicants.First().ApplicantId);

        outcome.Result.CombinationSummary.Should().Be("Renewal + Modification");

        var dstLines = outcome.Result.LineItems.Where(li => li.IsTax || li.ItemCode == FeeConstants.Codes.Dst).ToList();
        dstLines.Should().HaveCount(1);
        dstLines[0].Amount.Should().Be(30.00m);
        outcome.Result.TaxAmount.Should().Be(30.00m);

        var modLine = outcome.Result.LineItems.FirstOrDefault(li =>
            FeeConstants.Codes.NormalizeCanonicalCode(li.ItemCode, li.Particular) == FeeConstants.Codes.Modification);
        modLine.Should().NotBeNull();
        modLine!.Amount.Should().Be(120.00m);

        // 1RTG (180 * 3 = 540) + MOD (120) + 1x DST (30) = 690
        outcome.Result.SubTotal.Should().Be(660.00m);
        outcome.Result.TotalAmount.Should().Be(690.00m);
    }

    [Fact]
    public async Task RenewalWithDuplicate_RespectsRegionalConfigChargeToggle()
    {
        var tenantId = Guid.NewGuid();
        var serviceId = Guid.NewGuid();
        var renewalVariant = new ServiceVariant
        {
            Id = Guid.NewGuid(),
            ServiceId = serviceId,
            Type = ServiceVariantType.Renewal,
            Description = "Commercial Radio Operator Certificate (Renewal)"
        };
        var service = new Service
        {
            Id = serviceId,
            Code = "NTC_1_02",
            Name = "Radio Operator Certificate",
            ServiceCategory = new ServiceCategory { Type = ServiceCategoryType.Certificate, Name = "Radio Operator Certificates" },
            ServiceVariants = new List<ServiceVariant> { renewalVariant }
        };

        var app = BuildApplication(service, renewalVariant, null, includeModification: false, includeDuplicate: true, tenantId: tenantId, elementCode: "1RTG", validityYears: 3);

        // Case 1: ChargeDuplicateFeeOnCombinedRenewal = true (default)
        var configCharge = new Mock<IRegionalConfigurationService>();
        configCharge.Setup(c => c.GetConfigurationAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new RegionalConfigurationDto { TenantId = tenantId, ChargeDuplicateFeeOnCombinedRenewal = true });

        var sutCharge = new ApplicationFeeComputationService(CreateEngine(), regionalConfigurationService: configCharge.Object);
        var outcomeCharge = await sutCharge.ComputeForApplicationAsync(app, app.ApplicationApplicants.First().ApplicantId);

        outcomeCharge.Result.CombinationSummary.Should().Be("Renewal + Duplicate");
        outcomeCharge.Result.LineItems.Should().Contain(li => li.ItemCode == FeeConstants.Codes.Duplicate && li.Amount == 120.00m);
        outcomeCharge.Result.TaxAmount.Should().Be(30.00m);
        // 540 + 120 + 30 = 690
        outcomeCharge.Result.TotalAmount.Should().Be(690.00m);

        // Case 2: ChargeDuplicateFeeOnCombinedRenewal = false (waived, Affidavit of Loss only)
        var configWaive = new Mock<IRegionalConfigurationService>();
        configWaive.Setup(c => c.GetConfigurationAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new RegionalConfigurationDto { TenantId = tenantId, ChargeDuplicateFeeOnCombinedRenewal = false });

        var sutWaive = new ApplicationFeeComputationService(CreateEngine(), regionalConfigurationService: configWaive.Object);
        var outcomeWaive = await sutWaive.ComputeForApplicationAsync(app, app.ApplicationApplicants.First().ApplicantId);

        outcomeWaive.Result.LineItems.Should().NotContain(li => li.ItemCode == FeeConstants.Codes.Duplicate);
        outcomeWaive.Result.TaxAmount.Should().Be(30.00m);
        // 540 + 30 = 570
        outcomeWaive.Result.TotalAmount.Should().Be(570.00m);
        outcomeWaive.Result.Advisories.Should().Contain(a => a.Contains("waives the separate Duplicate Copy Fee"));
    }

    [Fact]
    public async Task RenewalWithModificationAndDuplicate_StacksAllThreeNonDstAndSingleDst()
    {
        var serviceId = Guid.NewGuid();
        var renewalVariant = new ServiceVariant
        {
            Id = Guid.NewGuid(),
            ServiceId = serviceId,
            Type = ServiceVariantType.Renewal,
            Description = "Commercial Radio Operator Certificate (Renewal)"
        };
        var modVariant = new ServiceVariant
        {
            Id = Guid.NewGuid(),
            ServiceId = serviceId,
            Type = ServiceVariantType.Modification,
            Description = "Commercial Radio Operator Certificate (Modification)"
        };
        var service = new Service
        {
            Id = serviceId,
            Code = "NTC_1_02",
            Name = "Radio Operator Certificate",
            ServiceCategory = new ServiceCategory { Type = ServiceCategoryType.Certificate, Name = "Radio Operator Certificates" },
            ServiceVariants = new List<ServiceVariant> { renewalVariant, modVariant }
        };

        var app = BuildApplication(service, renewalVariant, modVariant, includeModification: true, includeDuplicate: true, elementCode: "1RTG", validityYears: 3);
        var sut = new ApplicationFeeComputationService(CreateEngine());

        var outcome = await sut.ComputeForApplicationAsync(app, app.ApplicationApplicants.First().ApplicantId);

        outcome.Result.CombinationSummary.Should().Be("Renewal + Modification + Duplicate");
        outcome.Result.LineItems.Count(li => li.IsTax || li.ItemCode == FeeConstants.Codes.Dst).Should().Be(1);
        outcome.Result.TaxAmount.Should().Be(30.00m);
        outcome.Result.LineItems.Should().Contain(li => li.ItemCode == FeeConstants.Codes.Modification && li.Amount == 120.00m);
        outcome.Result.LineItems.Should().Contain(li => li.ItemCode == FeeConstants.Codes.Duplicate && li.Amount == 120.00m);
        // 540 (ROC 3yrs) + 120 (MOD) + 120 (DUP) + 30 (1x DST) = 810
        outcome.Result.TotalAmount.Should().Be(810.00m);
    }

    [Fact]
    public async Task FlmRslRenewalWithModification_StacksModificationComponentsWithoutDoublingDst()
    {
        var serviceId = Guid.NewGuid();
        var renewalVariant = new ServiceVariant
        {
            Id = Guid.NewGuid(),
            ServiceId = serviceId,
            Type = ServiceVariantType.Renewal,
            Description = "Fixed and Land Mobile RSL (Renewal)"
        };
        var modVariant = new ServiceVariant
        {
            Id = Guid.NewGuid(),
            ServiceId = serviceId,
            Type = ServiceVariantType.Modification,
            Description = "Fixed and Land Mobile RSL (Modification)"
        };
        var service = new Service
        {
            Id = serviceId,
            Code = "NTC_FLM_LICENSES",
            Name = "Fixed and Land Mobile Radio Station License",
            ServiceCategory = new ServiceCategory { Type = ServiceCategoryType.License, Name = "Licenses" },
            ServiceVariants = new List<ServiceVariant> { renewalVariant, modVariant }
        };

        var app = BuildApplication(service, renewalVariant, modVariant, includeModification: true, includeDuplicate: false, elementCode: "FX", validityYears: 1);
        var sut = new ApplicationFeeComputationService(CreateEngine());

        var outcome = await sut.ComputeForApplicationAsync(app, app.ApplicationApplicants.First().ApplicantId);

        outcome.Result.CombinationSummary.Should().Be("Renewal + Modification");
        outcome.Result.LineItems.Count(li => li.IsTax || li.ItemCode == FeeConstants.Codes.Dst).Should().Be(1);
        outcome.Result.TaxAmount.Should().Be(30.00m);
        outcome.Result.LineItems.Should().Contain(li =>
            FeeConstants.Codes.NormalizeCanonicalCode(li.ItemCode, li.Particular) == FeeConstants.Codes.Modification);
        outcome.Result.LineItems.Count(li =>
            FeeConstants.Codes.NormalizeCanonicalCode(li.ItemCode, li.Particular) == FeeConstants.Codes.FilingFee)
            .Should().BeLessThanOrEqualTo(1);
    }
}
