using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.ServiceInformations.Commands.CreateServiceInformation;
using EDGE.Application.ServiceInformations.Commands.DeleteServiceInformation;
using EDGE.Application.ServiceInformations.Commands.UpdateServiceInformation;
using EDGE.Application.ServiceInformations.Queries.GetServiceInformations;
using EDGE.Domain.Entities;
using FluentAssertions;
using Moq;
using Xunit;

namespace EDGE.Application.UnitTests.ServiceInformations;

public class ServiceInformationHandlersTests
{
    private readonly Mock<IServiceInformationRepository> _repoMock = new();
    private readonly Mock<IUnitOfWork> _uowMock = new();

    [Fact]
    public async Task CreateServiceInformation_Succeeds_WhenServiceHasNoExistingEntry()
    {
        var serviceId = Guid.NewGuid();
        _repoMock.Setup(r => r.GetByServiceIdAsync(serviceId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((ServiceInformation?)null);

        ServiceInformation? added = null;
        _repoMock.Setup(r => r.AddAsync(It.IsAny<ServiceInformation>(), It.IsAny<CancellationToken>()))
            .Callback<ServiceInformation, CancellationToken>((e, _) => added = e)
            .Returns(Task.CompletedTask);

        var handler = new CreateServiceInformationCommandHandler(_repoMock.Object, _uowMock.Object);
        var result = await handler.Handle(
            new CreateServiceInformationCommand(serviceId, "  Official info  ", "  Qualified citizens  "),
            CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        added.Should().NotBeNull();
        added!.ServiceId.Should().Be(serviceId);
        added.Information.Should().Be("Official info");
        added.WhoMayAvail.Should().Be("Qualified citizens");
        _uowMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task CreateServiceInformation_Fails_WhenDuplicateServiceIdExists()
    {
        var serviceId = Guid.NewGuid();
        _repoMock.Setup(r => r.GetByServiceIdAsync(serviceId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new ServiceInformation { Id = Guid.NewGuid(), ServiceId = serviceId });

        var handler = new CreateServiceInformationCommandHandler(_repoMock.Object, _uowMock.Object);
        var result = await handler.Handle(
            new CreateServiceInformationCommand(serviceId, "Info", "Citizens"),
            CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.Message.Should().Contain("already exists");
        _repoMock.Verify(r => r.AddAsync(It.IsAny<ServiceInformation>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task UpdateServiceInformation_Succeeds_AndRejectsDuplicateTargetService()
    {
        var id = Guid.NewGuid();
        var originalServiceId = Guid.NewGuid();
        var targetServiceId = Guid.NewGuid();

        var existing = new ServiceInformation
        {
            Id = id,
            ServiceId = originalServiceId,
            Information = "Old info",
            WhoMayAvail = "Old eligibility"
        };

        _repoMock.Setup(r => r.GetByIdAsync(id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(existing);
        _repoMock.Setup(r => r.GetByServiceIdAsync(targetServiceId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new ServiceInformation { Id = Guid.NewGuid(), ServiceId = targetServiceId });

        var handler = new UpdateServiceInformationCommandHandler(_repoMock.Object, _uowMock.Object);

        // Duplicate target service rejected
        var duplicateResult = await handler.Handle(
            new UpdateServiceInformationCommand(id, targetServiceId, "New info", "New eligibility"),
            CancellationToken.None);
        duplicateResult.Succeeded.Should().BeFalse();

        // Same service succeeds
        var updateResult = await handler.Handle(
            new UpdateServiceInformationCommand(id, originalServiceId, "  Updated info  ", "  Updated eligibility  "),
            CancellationToken.None);
        updateResult.Succeeded.Should().BeTrue();
        existing.Information.Should().Be("Updated info");
        existing.WhoMayAvail.Should().Be("Updated eligibility");
    }

    [Fact]
    public async Task DeleteServiceInformation_ReturnsNotFound_WhenMissing()
    {
        var id = Guid.NewGuid();
        _repoMock.Setup(r => r.GetByIdAsync(id, It.IsAny<CancellationToken>()))
            .ReturnsAsync((ServiceInformation?)null);

        var handler = new DeleteServiceInformationCommandHandler(_repoMock.Object, _uowMock.Object);
        var result = await handler.Handle(new DeleteServiceInformationCommand(id), CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.IsNotFound.Should().BeTrue();
    }

    [Fact]
    public async Task GetServiceInformations_ForwardsSearchServiceAndCategoryFiltersToRepository()
    {
        var serviceId = Guid.NewGuid();
        var categoryId = Guid.NewGuid();
        var item = new ServiceInformation
        {
            Id = Guid.NewGuid(),
            ServiceId = serviceId,
            Information = "Citizen's Charter info",
            WhoMayAvail = "Licensed operators",
            Service = new Service
            {
                Id = serviceId,
                Name = "Radio Operator Certificate",
                ServiceCategoryId = categoryId,
                ServiceCategory = new ServiceCategory { Id = categoryId, Name = "Certificates" }
            }
        };

        _repoMock.Setup(r => r.GetPagedAsync("radio", serviceId, 2, 25, It.IsAny<CancellationToken>(), categoryId))
            .ReturnsAsync((new List<ServiceInformation> { item }, 1));

        var handler = new GetServiceInformationsQueryHandler(_repoMock.Object);
        var response = await handler.Handle(
            new GetServiceInformationsQuery("radio", serviceId, 2, 25, categoryId),
            CancellationToken.None);

        response.Succeeded.Should().BeTrue();
        response.TotalCount.Should().Be(1);
        response.Data.Should().ContainSingle();
        response.Data[0].CategoryName.Should().Be("Certificates");
        response.Data[0].ServiceTitle.Should().Be("Radio Operator Certificate");
    }

    [Fact]
    public void Validators_RejectEmptyRequiredFields()
    {
        var createValidator = new CreateServiceInformationCommandValidator();
        var createResult = createValidator.Validate(new CreateServiceInformationCommand(Guid.Empty, "", ""));
        createResult.IsValid.Should().BeFalse();
        createResult.Errors.Should().HaveCount(3);

        var updateValidator = new UpdateServiceInformationCommandValidator();
        var updateResult = updateValidator.Validate(new UpdateServiceInformationCommand(Guid.Empty, Guid.Empty, "", ""));
        updateResult.IsValid.Should().BeFalse();
        updateResult.Errors.Should().HaveCount(4);
    }
}
