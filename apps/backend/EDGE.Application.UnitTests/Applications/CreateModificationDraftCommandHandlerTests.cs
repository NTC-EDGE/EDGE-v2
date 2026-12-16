using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.Extensions.Logging;
using Moq;
using Xunit;
using EDGE.Application.Applications.Commands.CreateModificationDraft;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.UnitTests.Applications;

public class CreateModificationDraftCommandHandlerTests
{
    private readonly Mock<IApplicationFullRepository> _appRepoMock = new();
    private readonly Mock<IApplicantRepository> _applicantRepoMock = new();
    private readonly Mock<IServiceVariantRepository> _variantRepoMock = new();
    private readonly Mock<IFormRepository> _formRepoMock = new();
    private readonly Mock<ICurrentUserService> _currentUserMock = new();
    private readonly Mock<IUserRepository> _userRepoMock = new();
    private readonly Mock<IUnitOfWork> _unitOfWorkMock = new();
    private readonly Mock<IRegionalConfigurationService> _regionalConfigMock = new();

    private readonly CreateModificationDraftCommandHandler _handler;

    public CreateModificationDraftCommandHandlerTests()
    {
        _regionalConfigMock
            .Setup(r => r.GetServiceVisibilityAsync(It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new ServicePrerequisiteVisibilityDto());

        _handler = new CreateModificationDraftCommandHandler(
            _appRepoMock.Object,
            _applicantRepoMock.Object,
            _variantRepoMock.Object,
            _formRepoMock.Object,
            _currentUserMock.Object,
            _userRepoMock.Object,
            _unitOfWorkMock.Object,
            Mock.Of<ILogger<CreateModificationDraftCommandHandler>>(),
            _regionalConfigMock.Object);
    }

    [Fact]
    public async Task Handle_ShouldCreateNewSingleModificationDraft_AndInjectLicenseMetadata()
    {
        var owner = new User { Id = Guid.NewGuid(), FirstName = "Juan", LastName = "Dela Cruz", Email = "juan@test.com" };
        var tenantId = Guid.NewGuid();
        var serviceId = Guid.NewGuid();
        var newVariantId = Guid.NewGuid();
        var modVariantId = Guid.NewGuid();
        var formId = Guid.NewGuid();
        var licenseFieldId = Guid.NewGuid();
        var callSignFieldId = Guid.NewGuid();
        var stationLocFieldId = Guid.NewGuid();

        var service = new Service
        {
            Id = serviceId,
            Name = "Radio Station License",
            ServiceCategory = new ServiceCategory { Id = Guid.NewGuid(), Name = "Licenses", Code = "LIC", Type = ServiceCategoryType.License },
            Contract = "{\"allowsBulkSubmission\":true}"
        };

        var srcApplicant = new Applicant
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            UserId = owner.Id,
            ServiceId = serviceId,
            Service = service,
            ServiceVariantId = newVariantId,
            ApplicantType = ApplicantType.Company,
            Status = ApplicantStatus.Complete,
            CompanyDetail = new CompanyDetail { Name = "Acme Telecom", Address = "Makati", RegistrationNumber = "SEC-123", ContactNumber = "09171234567", Email = "ops@acme.ph" },
            ApplicantDetail = new ApplicantDetail { FirstName = "Juan", LastName = "Dela Cruz", Address = "Makati", ContactNumber = "09171234567", EmailAddress = "juan@test.com" }
        };

        var sourceApp = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            UserId = owner.Id,
            Status = ApplicationStatus.Completed,
            Intent = ApplicationIntent.Regular,
            SubmissionMode = SubmissionMode.Single,
            ApplicationNumber = "APP-2026-0001",
            ReferenceNumber = "REF-AAAA1111",
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new() { ApplicantId = srcApplicant.Id, Applicant = srcApplicant, SequenceOrder = 1 }
            },
            FormSubmissions = new List<FormSubmission>
            {
                new()
                {
                    ApplicantId = srcApplicant.Id,
                    FormId = formId,
                    FieldValues = new List<FormFieldValue>
                    {
                        new() { FieldId = stationLocFieldId, CustomLabel = "Station Location", Value = "Cebu City" }
                    }
                }
            },
            IssuedDocumentDetails = new List<IssuedDocumentDetail>
            {
                new()
                {
                    ApplicantId = srcApplicant.Id,
                    DocumentType = "License",
                    LicenseNumber = "RSL-2026-0099",
                    CallSign = "DU7ABC",
                    ApprovalStage = IssuanceApprovalStage.Released
                }
            }
        };

        var targetForm = new Form
        {
            Id = formId,
            ServiceId = serviceId,
            ServiceVariantId = modVariantId,
            Sections = new List<FormSection>
            {
                new()
                {
                    SectionFields = new List<SectionField>
                    {
                        new() { FieldId = stationLocFieldId, Field = new Field { Id = stationLocFieldId, Label = "Station Location" } },
                        new() { FieldId = licenseFieldId, Field = new Field { Id = licenseFieldId, Label = "Previous License Number" } },
                        new() { FieldId = callSignFieldId, Field = new Field { Id = callSignFieldId, Label = "Call Sign" } }
                    }
                }
            }
        };

        _userRepoMock.Setup(u => u.ResolveCurrentUserAsync(_currentUserMock.Object, It.IsAny<CancellationToken>())).ReturnsAsync(owner);
        _appRepoMock.Setup(a => a.GetByIdWithDetailsAsync(sourceApp.Id, true, It.IsAny<CancellationToken>())).ReturnsAsync(sourceApp);
        _variantRepoMock.Setup(v => v.GetByServiceIdAsync(serviceId, It.IsAny<CancellationToken>())).ReturnsAsync(new List<ServiceVariant>
        {
            new() { Id = newVariantId, ServiceId = serviceId, Type = ServiceVariantType.New },
            new() { Id = modVariantId, ServiceId = serviceId, Type = ServiceVariantType.Modification, Description = "Modification" }
        });
        _formRepoMock.Setup(f => f.GetFormByServiceIdAsync(serviceId, modVariantId, null, It.IsAny<CancellationToken>())).ReturnsAsync(targetForm);

        Domain.Entities.Application? createdApp = null;
        _appRepoMock.Setup(a => a.AddAsync(It.IsAny<Domain.Entities.Application>(), It.IsAny<CancellationToken>()))
            .Callback<Domain.Entities.Application, CancellationToken>((app, _) => createdApp = app)
            .Returns(Task.CompletedTask);

        var capturedValues = new List<FormFieldValue>();
        _appRepoMock.Setup(a => a.AddFormFieldValueAsync(It.IsAny<FormFieldValue>(), It.IsAny<CancellationToken>()))
            .Callback<FormFieldValue, CancellationToken>((fv, _) => capturedValues.Add(fv))
            .Returns(Task.CompletedTask);

        var result = await _handler.Handle(new CreateModificationDraftCommand(sourceApp.Id), CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Data.Should().NotBeNull();
        result.Data!.SubmissionMode.Should().Be("Single");
        result.Data.ServiceVariantId.Should().Be(modVariantId);
        result.Data.ServiceVariantType.Should().Be("Modification");

        createdApp.Should().NotBeNull();
        createdApp!.Id.Should().NotBe(sourceApp.Id);
        createdApp.Status.Should().Be(ApplicationStatus.Draft);
        createdApp.RenewedFromApplicationId.Should().BeNull();

        capturedValues.Should().Contain(v => v.FieldId == stationLocFieldId && v.Value == "Cebu City");
        capturedValues.Should().Contain(v => v.FieldId == licenseFieldId && v.Value == "RSL-2026-0099");
        capturedValues.Should().Contain(v => v.FieldId == callSignFieldId && v.Value == "DU7ABC");
        _unitOfWorkMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldCreateBulkOrSingleDraft_BasedOnCheckedBulkApplicantIds()
    {
        var owner = new User { Id = Guid.NewGuid(), FirstName = "Ana", LastName = "Reyes" };
        var tenantId = Guid.NewGuid();
        var serviceId = Guid.NewGuid();
        var modVariantId = Guid.NewGuid();
        var service = new Service { Id = serviceId, Name = "Radio Station License", Contract = "{\"allowsBulkSubmission\":true}" };

        var a1 = new Applicant { Id = Guid.NewGuid(), ServiceId = serviceId, Service = service, Status = ApplicantStatus.Complete, ApplicantType = ApplicantType.Company };
        var a2 = new Applicant { Id = Guid.NewGuid(), ServiceId = serviceId, Service = service, Status = ApplicantStatus.Complete, ApplicantType = ApplicantType.Company };
        var a3 = new Applicant { Id = Guid.NewGuid(), ServiceId = serviceId, Service = service, Status = ApplicantStatus.Incomplete, ApplicantType = ApplicantType.Company };

        var sourceApp = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            UserId = owner.Id,
            Status = ApplicationStatus.Completed,
            Intent = ApplicationIntent.Regular,
            SubmissionMode = SubmissionMode.Bulk,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new() { ApplicantId = a1.Id, Applicant = a1, SequenceOrder = 1 },
                new() { ApplicantId = a2.Id, Applicant = a2, SequenceOrder = 2 },
                new() { ApplicantId = a3.Id, Applicant = a3, SequenceOrder = 3 }
            }
        };

        _userRepoMock.Setup(u => u.ResolveCurrentUserAsync(_currentUserMock.Object, It.IsAny<CancellationToken>())).ReturnsAsync(owner);
        _appRepoMock.Setup(a => a.GetByIdWithDetailsAsync(sourceApp.Id, true, It.IsAny<CancellationToken>())).ReturnsAsync(sourceApp);
        _variantRepoMock.Setup(v => v.GetByServiceIdAsync(serviceId, It.IsAny<CancellationToken>())).ReturnsAsync(new List<ServiceVariant>
        {
            new() { Id = modVariantId, ServiceId = serviceId, Type = ServiceVariantType.Modification }
        });

        // Selecting 2 completed applicants creates a Bulk modification draft
        var bulkResult = await _handler.Handle(
            new CreateModificationDraftCommand(sourceApp.Id, new List<Guid> { a1.Id, a2.Id }),
            CancellationToken.None);
        bulkResult.Succeeded.Should().BeTrue();
        bulkResult.Data!.SubmissionMode.Should().Be("Bulk");

        // Selecting 1 completed applicant creates a Single modification draft
        var singleResult = await _handler.Handle(
            new CreateModificationDraftCommand(sourceApp.Id, new List<Guid> { a2.Id }),
            CancellationToken.None);
        singleResult.Succeeded.Should().BeTrue();
        singleResult.Data!.SubmissionMode.Should().Be("Single");

        // Selecting an Incomplete/Declined applicant must be rejected
        var invalidResult = await _handler.Handle(
            new CreateModificationDraftCommand(sourceApp.Id, new List<Guid> { a3.Id }),
            CancellationToken.None);
        invalidResult.Succeeded.Should().BeFalse();
    }

    [Fact]
    public async Task Handle_ShouldRejectNonCompletedOrUnauthorizedOrUnsupportedServices()
    {
        var owner = new User { Id = Guid.NewGuid(), FirstName = "User", LastName = "One" };
        var stranger = new User { Id = Guid.NewGuid(), FirstName = "Other", LastName = "User", IsSuperAdmin = false };
        var serviceId = Guid.NewGuid();

        var pendingApp = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            TenantId = Guid.NewGuid(),
            UserId = owner.Id,
            Status = ApplicationStatus.Evaluating,
            Intent = ApplicationIntent.Regular
        };

        _userRepoMock.Setup(u => u.ResolveCurrentUserAsync(_currentUserMock.Object, It.IsAny<CancellationToken>())).ReturnsAsync(owner);
        _appRepoMock.Setup(a => a.GetByIdWithDetailsAsync(pendingApp.Id, true, It.IsAny<CancellationToken>())).ReturnsAsync(pendingApp);

        var pendingRes = await _handler.Handle(new CreateModificationDraftCommand(pendingApp.Id), CancellationToken.None);
        pendingRes.Succeeded.Should().BeFalse();
        pendingRes.Message.Should().Contain("completed");

        // Non-owner throws UnauthorizedAccessException
        _userRepoMock.Setup(u => u.ResolveCurrentUserAsync(_currentUserMock.Object, It.IsAny<CancellationToken>())).ReturnsAsync(stranger);
        var act = () => _handler.Handle(new CreateModificationDraftCommand(pendingApp.Id), CancellationToken.None);
        await act.Should().ThrowAsync<UnauthorizedAccessException>();

        // Service with no Modification variant fails cleanly
        _userRepoMock.Setup(u => u.ResolveCurrentUserAsync(_currentUserMock.Object, It.IsAny<CancellationToken>())).ReturnsAsync(owner);
        var examApp = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            TenantId = Guid.NewGuid(),
            UserId = owner.Id,
            Status = ApplicationStatus.Completed,
            Intent = ApplicationIntent.Regular,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new() { ApplicantId = Guid.NewGuid(), Applicant = new Applicant { ServiceId = serviceId, Status = ApplicantStatus.Complete } }
            }
        };
        _appRepoMock.Setup(a => a.GetByIdWithDetailsAsync(examApp.Id, true, It.IsAny<CancellationToken>())).ReturnsAsync(examApp);
        _variantRepoMock.Setup(v => v.GetByServiceIdAsync(serviceId, It.IsAny<CancellationToken>())).ReturnsAsync(new List<ServiceVariant>
        {
            new() { Id = Guid.NewGuid(), ServiceId = serviceId, Type = ServiceVariantType.FirstTaker }
        });

        var examRes = await _handler.Handle(new CreateModificationDraftCommand(examApp.Id), CancellationToken.None);
        examRes.Succeeded.Should().BeFalse();
        examRes.Message.Should().Contain("Modification is not available");
    }
}
