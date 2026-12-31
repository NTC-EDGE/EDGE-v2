using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Applications.Commands.RenewApplication;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using FluentAssertions;
using Microsoft.Extensions.Logging;
using Moq;

namespace EDGE.Application.UnitTests.Applications;

public class RenewApplicationCommandTests
{
    [Fact]
    public async Task RenewApplication_LegacyExpiredLicense_SubmitsNewRenewalAndLinksSource()
    {
        var userId = Guid.NewGuid();
        var tenantId = Guid.NewGuid();
        var serviceId = Guid.NewGuid();
        var newVariantId = Guid.NewGuid();
        var renewalVariantId = Guid.NewGuid();
        var sourceAppId = Guid.NewGuid();
        var sourceApplicantId = Guid.NewGuid();
        var sourceFormId = Guid.NewGuid();
        var renewalFormId = Guid.NewGuid();
        var fieldId = Guid.NewGuid();

        var user = new User
        {
            Id = userId,
            FirstName = "Juan",
            LastName = "Dela Cruz",
            Email = "juan@example.com"
        };

        var sourceApplicant = new Applicant
        {
            Id = sourceApplicantId,
            TenantId = tenantId,
            UserId = null, // Legacy import matched by email
            ApplicantType = ApplicantType.Individual,
            ServiceId = serviceId,
            ServiceVariantId = newVariantId,
            ApplicantDetail = new ApplicantDetail
            {
                Id = Guid.NewGuid(),
                FirstName = "Juan",
                LastName = "Dela Cruz",
                EmailAddress = "juan@example.com",
                ContactNumber = "09171234567",
                Address = "123 Main St"
            }
        };

        var sourceApp = new EDGE.Domain.Entities.Application
        {
            Id = sourceAppId,
            TenantId = tenantId,
            ReferenceNumber = "LEG-R07-2023-ABC123",
            ApplicationNumber = "LEG-2023-001",
            Status = ApplicationStatus.Completed,
            Intent = ApplicationIntent.Regular,
            SubmissionMode = SubmissionMode.Single,
            Office = "Region VII",
            UserId = null, // Legacy import without direct UserId; matched by applicant email
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new ApplicationApplicant
                {
                    ApplicationId = sourceAppId,
                    ApplicantId = sourceApplicantId,
                    Applicant = sourceApplicant,
                    SequenceOrder = 1
                }
            },
            IssuedDocumentDetails = new List<IssuedDocumentDetail>
            {
                new IssuedDocumentDetail
                {
                    Id = Guid.NewGuid(),
                    ApplicationId = sourceAppId,
                    DocumentType = "License",
                    FormNumber = "NTC-R07-2023-001",
                    LicenseNumber = "RSL-2023-001",
                    IssueDate = DateTime.UtcNow.AddYears(-3),
                    ExpiryDate = DateTime.UtcNow.AddDays(-5) // Expired 5 days ago
                }
            },
            FormSubmissions = new List<FormSubmission>
            {
                new FormSubmission
                {
                    Id = Guid.NewGuid(),
                    ApplicationId = sourceAppId,
                    FormId = sourceFormId,
                    ApplicantId = sourceApplicantId,
                    FieldValues = new List<FormFieldValue>
                    {
                        new FormFieldValue
                        {
                            Id = Guid.NewGuid(),
                            FieldId = fieldId,
                            Value = "VHF 156.8 MHz"
                        }
                    }
                }
            },
            Renewals = new List<EDGE.Domain.Entities.Application>()
        };

        EDGE.Domain.Entities.Application? createdApp = null;
        Applicant? createdApplicant = null;
        var addedHistories = new List<ApplicationHistory>();

        var appRepo = new Mock<IApplicationFullRepository>();
        appRepo.Setup(r => r.GetByIdWithDetailsAsync(sourceAppId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(sourceApp);
        appRepo.Setup(r => r.AddAsync(It.IsAny<EDGE.Domain.Entities.Application>(), It.IsAny<CancellationToken>()))
            .Callback<EDGE.Domain.Entities.Application, CancellationToken>((a, _) => createdApp = a)
            .Returns(Task.CompletedTask);
        appRepo.Setup(r => r.AddApplicationApplicantAsync(It.IsAny<ApplicationApplicant>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        appRepo.Setup(r => r.AddFormSubmissionAsync(It.IsAny<FormSubmission>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        appRepo.Setup(r => r.AddFormFieldValueAsync(It.IsAny<FormFieldValue>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        appRepo.Setup(r => r.AddApplicationStatusHistoryAsync(It.IsAny<ApplicationStatusHistory>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        appRepo.Setup(r => r.AddApplicationHistoryAsync(It.IsAny<ApplicationHistory>(), It.IsAny<CancellationToken>()))
            .Callback<ApplicationHistory, CancellationToken>((h, _) => addedHistories.Add(h))
            .Returns(Task.CompletedTask);

        var applicantRepo = new Mock<IApplicantRepository>();
        applicantRepo.Setup(r => r.AddApplicantDetailAsync(It.IsAny<ApplicantDetail>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        applicantRepo.Setup(r => r.AddApplicantAsync(It.IsAny<Applicant>(), It.IsAny<CancellationToken>()))
            .Callback<Applicant, CancellationToken>((a, _) => createdApplicant = a)
            .Returns(Task.CompletedTask);

        var variantRepo = new Mock<IServiceVariantRepository>();
        variantRepo.Setup(r => r.GetByServiceIdAsync(serviceId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ServiceVariant>
            {
                new ServiceVariant { Id = newVariantId, ServiceId = serviceId, Type = ServiceVariantType.New },
                new ServiceVariant { Id = renewalVariantId, ServiceId = serviceId, Type = ServiceVariantType.Renewal }
            });

        var formRepo = new Mock<IFormRepository>();
        formRepo.Setup(r => r.GetFormByServiceIdAsync(serviceId, renewalVariantId, null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Form { Id = renewalFormId });

        var currentUserSvc = new Mock<ICurrentUserService>();
        var userRepo = new Mock<IUserRepository>();
        userRepo.Setup(r => r.ResolveCurrentUserAsync(currentUserSvc.Object, It.IsAny<CancellationToken>()))
            .ReturnsAsync(user);

        var uow = new Mock<IUnitOfWork>();
        uow.Setup(u => u.BeginTransactionAsync(It.IsAny<CancellationToken>())).Returns(Task.CompletedTask);
        uow.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>())).ReturnsAsync(1);
        uow.Setup(u => u.CommitTransactionAsync(It.IsAny<CancellationToken>())).Returns(Task.CompletedTask);

        var sysCfg = new Mock<ISystemConfigRepository>();
        sysCfg.Setup(c => c.GetByKeyAsync("Renewal:DaysBeforeExpiration", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new SystemConfig { Key = "Renewal:DaysBeforeExpiration", Value = "30,15,1,0" });

        var handler = new RenewApplicationCommandHandler(
            appRepo.Object,
            applicantRepo.Object,
            variantRepo.Object,
            formRepo.Object,
            currentUserSvc.Object,
            userRepo.Object,
            uow.Object,
            Mock.Of<ILogger<RenewApplicationCommandHandler>>(),
            systemConfigRepository: sysCfg.Object);

        var res = await handler.Handle(new RenewApplicationCommand(sourceAppId), CancellationToken.None);

        res.Succeeded.Should().BeTrue();
        res.Data.Should().NotBeNull();
        res.Data!.Status.Should().Be("Submitted");
        res.Data.RenewedFromApplicationId.Should().Be(sourceAppId);

        createdApp.Should().NotBeNull();
        createdApp!.Status.Should().Be(ApplicationStatus.Submitted);
        createdApp.RenewedFromApplicationId.Should().Be(sourceAppId);
        createdApp.UserId.Should().Be(userId);
        createdApp.IsGuest.Should().BeFalse();

        createdApplicant.Should().NotBeNull();
        createdApplicant!.ServiceVariantId.Should().Be(renewalVariantId);

        addedHistories.Should().Contain(h => h.ApplicationId == sourceAppId && h.Action == "Renewal Initiated");
        addedHistories.Should().Contain(h => h.ApplicationId == createdApp.Id && h.ToStatus == ApplicationStatus.Submitted);
    }

    [Fact]
    public async Task RenewApplication_BlocksOutsideConfiguredWindow_AndBlocksDuplicateActiveRenewal()
    {
        var userId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var user = new User { Id = userId, Email = "client@example.com" };

        var tooEarlyApp = new EDGE.Domain.Entities.Application
        {
            Id = appId,
            UserId = userId,
            Status = ApplicationStatus.Completed,
            Intent = ApplicationIntent.Regular,
            IssuedDocumentDetails = new List<IssuedDocumentDetail>
            {
                new IssuedDocumentDetail
                {
                    Id = Guid.NewGuid(),
                    ApplicationId = appId,
                    ExpiryDate = DateTime.UtcNow.AddDays(45) // Outside 30-day window
                }
            },
            Renewals = new List<EDGE.Domain.Entities.Application>()
        };

        var appRepo = new Mock<IApplicationFullRepository>();
        appRepo.Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(tooEarlyApp);

        var currentUserSvc = new Mock<ICurrentUserService>();
        var userRepo = new Mock<IUserRepository>();
        userRepo.Setup(r => r.ResolveCurrentUserAsync(currentUserSvc.Object, It.IsAny<CancellationToken>()))
            .ReturnsAsync(user);

        var sysCfg = new Mock<ISystemConfigRepository>();
        sysCfg.Setup(c => c.GetByKeyAsync("Renewal:DaysBeforeExpiration", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new SystemConfig { Key = "Renewal:DaysBeforeExpiration", Value = "30,15,1,0" });

        var handler = new RenewApplicationCommandHandler(
            appRepo.Object,
            Mock.Of<IApplicantRepository>(),
            Mock.Of<IServiceVariantRepository>(),
            Mock.Of<IFormRepository>(),
            currentUserSvc.Object,
            userRepo.Object,
            Mock.Of<IUnitOfWork>(),
            Mock.Of<ILogger<RenewApplicationCommandHandler>>(),
            systemConfigRepository: sysCfg.Object);

        var earlyRes = await handler.Handle(new RenewApplicationCommand(appId), CancellationToken.None);
        earlyRes.Succeeded.Should().BeFalse();
        earlyRes.Message.Should().Contain("30 days before expiration");

        // Now mark an active submitted renewal on the source app
        tooEarlyApp.IssuedDocumentDetails.First().ExpiryDate = DateTime.UtcNow.AddDays(-2);
        tooEarlyApp.Renewals.Add(new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            Status = ApplicationStatus.Submitted,
            ReferenceNumber = "REF-ACTIVE01"
        });

        var dupRes = await handler.Handle(new RenewApplicationCommand(appId), CancellationToken.None);
        dupRes.Succeeded.Should().BeFalse();
        dupRes.Message.Should().Contain("already in progress");
    }
}
