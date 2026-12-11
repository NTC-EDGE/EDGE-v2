using System;
using System.Linq;
using EDGE.Application.Applications.Helpers;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Services;
using EDGE.Infrastructure.Printing.Services.Fields;
using FluentAssertions;

namespace EDGE.Application.UnitTests.Applications;

public class CombinationApplicationPolicyTests
{
    [Fact]
    public void ValidateCombination_RejectsNewWithModificationOrDuplicate()
    {
        var serviceId = Guid.NewGuid();
        var service = new Service
        {
            Id = serviceId,
            Name = "Radio Operator Certificate",
            Code = "NTC_1_02",
            ServiceCategory = new ServiceCategory { Type = ServiceCategoryType.Certificate, Name = "Certificates" }
        };
        var newVariant = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Type = ServiceVariantType.New };
        var modVariant = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Type = ServiceVariantType.Modification };

        var modResult = CombinationApplicationPolicyHelper.ValidateCombination(service, newVariant, modVariant, true, false);
        modResult.IsValid.Should().BeFalse();
        modResult.ErrorMessage.Should().Contain("cannot be combined");

        var dupResult = CombinationApplicationPolicyHelper.ValidateCombination(service, newVariant, null, false, true);
        dupResult.IsValid.Should().BeFalse();
        dupResult.ErrorMessage.Should().Contain("cannot be combined");
    }

    [Fact]
    public void ValidateCombination_RejectsExamComplaintAndCopyOnlyServices()
    {
        var examService = new Service
        {
            Id = Guid.NewGuid(),
            Name = "Radio Operator Examination",
            Code = "NTC_1_01",
            ServiceCategory = new ServiceCategory { Type = ServiceCategoryType.Exam, Name = "Exams" }
        };
        var examVariant = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = examService.Id, Type = ServiceVariantType.Renewal };
        CombinationApplicationPolicyHelper.ValidateCombination(examService, examVariant, null, false, true).IsValid.Should().BeFalse();

        var complaintService = new Service
        {
            Id = Guid.NewGuid(),
            Name = "Blocking of Lost Cellphone",
            Code = "NTC_1_24",
            ServiceCategory = new ServiceCategory { Type = ServiceCategoryType.RequestsAndComplaints, Name = "Requests & Complaints" }
        };
        var complaintVariant = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = complaintService.Id, Type = ServiceVariantType.Renewal };
        CombinationApplicationPolicyHelper.ValidateCombination(complaintService, complaintVariant, null, false, true).IsValid.Should().BeFalse();

        var copyOnlyService = new Service
        {
            Id = Guid.NewGuid(),
            Name = "Duplicate / Certified True Copy of License",
            Code = "NTC_1_21",
            ServiceCategory = new ServiceCategory { Type = ServiceCategoryType.License, Name = "Licenses" }
        };
        var copyVariant = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = copyOnlyService.Id, Type = ServiceVariantType.Renewal };
        CombinationApplicationPolicyHelper.ValidateCombination(copyOnlyService, copyVariant, null, false, true).IsValid.Should().BeFalse();
    }

    [Fact]
    public void ValidateCombination_RejectsCrossServiceVariantMismatch()
    {
        var serviceA = new Service
        {
            Id = Guid.NewGuid(),
            Name = "Commercial ROC",
            Code = "NTC_1_02",
            ServiceCategory = new ServiceCategory { Type = ServiceCategoryType.Certificate }
        };
        var primary = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceA.Id, Type = ServiceVariantType.Renewal };
        var foreignSecondary = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = Guid.NewGuid(), Type = ServiceVariantType.Modification };

        var result = CombinationApplicationPolicyHelper.ValidateCombination(serviceA, primary, foreignSecondary, true, false);
        result.IsValid.Should().BeFalse();
        result.ErrorMessage.Should().Contain("same service");
    }

    [Fact]
    public void NormalizeCombination_CanonicalizesModificationPrimaryWithRenewalSecondary()
    {
        var serviceId = Guid.NewGuid();
        var renewalVariant = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Type = ServiceVariantType.Renewal };
        var modVariant = new ServiceVariant { Id = Guid.NewGuid(), ServiceId = serviceId, Type = ServiceVariantType.Modification };

        var normalized = CombinationApplicationPolicyHelper.NormalizeCombination(modVariant, renewalVariant, false, true);

        normalized.SwappedPrimaryAndSecondary.Should().BeTrue();
        normalized.PrimaryServiceVariantId.Should().Be(renewalVariant.Id);
        normalized.PrimaryVariantType.Should().Be(ServiceVariantType.Renewal);
        normalized.SecondaryServiceVariantId.Should().Be(modVariant.Id);
        normalized.SecondaryVariantType.Should().Be(ServiceVariantType.Modification);
        normalized.IncludeModification.Should().BeTrue();
        normalized.IncludeDuplicate.Should().BeTrue();
    }

    [Fact]
    public void ResolveArtaProcessingTier_EscalatesToHighestComplexity()
    {
        CombinationApplicationPolicyHelper.ResolveArtaProcessingTier(
            ServiceCategoryType.Certificate, "NTC_1_02", "Commercial ROC", ServiceVariantType.Renewal, false, false)
            .Should().Be(CombinationApplicationPolicyHelper.ArtaSimple);

        CombinationApplicationPolicyHelper.ResolveArtaProcessingTier(
            ServiceCategoryType.Certificate, "NTC_1_02", "Commercial ROC", ServiceVariantType.Renewal, true, false)
            .Should().Be(CombinationApplicationPolicyHelper.ArtaComplex);

        CombinationApplicationPolicyHelper.ResolveArtaProcessingTier(
            ServiceCategoryType.License, "NTC_1_11", "Fixed and Land Mobile RSL", ServiceVariantType.Renewal, true, true)
            .Should().Be(CombinationApplicationPolicyHelper.ArtaHighlyTechnical);
    }

    [Fact]
    public void PdfOverlayMappers_CheckBothRenewalAndModificationAndAnnotateDuplicate()
    {
        var ntc102 = new Ntc102Application
        {
            TypeOfApplication = TypeOfApplication.Renewal,
            IncludeModification = true,
            IncludeDuplicate = true,
            ModificationReason = "Change of Surname"
        };

        var overlays102 = Ntc102FlatPdfOverlayMapper.MapToFieldOverlays(ntc102);
        var checkedFields102 = overlays102.OfType<CheckboxFieldOverlay>().Where(c => c.IsChecked).Select(c => c.Field.Name).ToList();
        checkedFields102.Should().Contain(Ntc102Fields.TypeOfApplication.Renewal.Name);
        checkedFields102.Should().Contain(Ntc102Fields.TypeOfApplication.Modification.Name);
        checkedFields102.Should().NotContain(Ntc102Fields.TypeOfApplication.New.Name);

        var reasonOverlay102 = overlays102.OfType<TextFieldOverlay>()
            .FirstOrDefault(t => t.Field.Name == Ntc102Fields.TypeOfApplication.ModificationReason.Name);
        reasonOverlay102.Should().NotBeNull();
        reasonOverlay102!.Text.Should().Contain("Change of Surname");
        reasonOverlay102.Text.Should().Contain("WITH DUPLICATE REPLACEMENT");

        var ntc103 = new Ntc103Application
        {
            TypeOfApplication = TypeOfApplication.Renewal,
            IncludeModification = true,
            IncludeDuplicate = false,
            ModificationReason = "Equipment Addition"
        };
        var checkedFields103 = Ntc103FlatPdfOverlayMapper.MapToFieldOverlays(ntc103)
            .OfType<CheckboxFieldOverlay>().Where(c => c.IsChecked).Select(c => c.Field.Name).ToList();
        checkedFields103.Should().Contain(Ntc103Fields.TypeOfApplication.Renewal.Name);
        checkedFields103.Should().Contain(Ntc103Fields.TypeOfApplication.Modification.Name);

        var ntc104 = new Ntc104Application
        {
            TypeOfApplication = TypeOfApplication.Renewal,
            IncludeModification = true,
            IncludeDuplicate = true
        };
        var checkedFields104 = Ntc104FlatPdfOverlayMapper.MapToFieldOverlays(ntc104)
            .OfType<CheckboxFieldOverlay>().Where(c => c.IsChecked).Select(c => c.Field.Name).ToList();
        checkedFields104.Should().Contain(Ntc104Fields.TypeOfApplication.Renewal.Name);
        checkedFields104.Should().Contain(Ntc104Fields.TypeOfApplication.Modification.Name);
    }
}
