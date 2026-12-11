using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Moq;
using Xunit;
using EDGE.Application.Applications.Commands.SubmitApplication;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Tenants.Commands.UpdateTenantServiceVisibility;
using EDGE.Domain.Entities;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Persistence.Repositories;
using EDGE.Infrastructure.Services;

namespace EDGE.Application.UnitTests.Tenants;

public class ServicePrerequisiteVisibilityTests
{
    private static ApplicationDbContext CreateInMemoryContext()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"ServiceVisibilityTests_{Guid.NewGuid()}")
            .Options;
        return new ApplicationDbContext(options);
    }

    [Fact]
    public async Task Validator_ShouldRejectEmptyTenantId_AndEmptyGuidEntries()
    {
        var validator = new UpdateTenantServiceVisibilityCommandValidator();

        var emptyTenantCmd = new UpdateTenantServiceVisibilityCommand(
            Guid.Empty,
            new List<Guid> { Guid.NewGuid() },
            new List<Guid>(),
            new List<Guid>(),
            new List<Guid>());

        var emptyTenantResult = await validator.ValidateAsync(emptyTenantCmd);
        emptyTenantResult.IsValid.Should().BeFalse();

        var emptyItemCmd = new UpdateTenantServiceVisibilityCommand(
            Guid.NewGuid(),
            new List<Guid> { Guid.Empty },
            new List<Guid>(),
            new List<Guid>(),
            new List<Guid>());

        var emptyItemResult = await validator.ValidateAsync(emptyItemCmd);
        emptyItemResult.IsValid.Should().BeFalse();

        var validCmd = new UpdateTenantServiceVisibilityCommand(
            Guid.NewGuid(),
            new List<Guid> { Guid.NewGuid() },
            new List<Guid> { Guid.NewGuid() },
            new List<Guid> { Guid.NewGuid() },
            new List<Guid> { Guid.NewGuid() });

        var validResult = await validator.ValidateAsync(validCmd);
        validResult.IsValid.Should().BeTrue();
    }

    [Fact]
    public async Task UpdateCommandHandler_ShouldFail_WhenTenantDoesNotExist()
    {
        var tenantRepo = new Mock<ITenantRepository>();
        var configService = new Mock<IRegionalConfigurationService>();
        tenantRepo
            .Setup(r => r.GetByIdAsync(It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((Tenant?)null);

        var handler = new UpdateTenantServiceVisibilityCommandHandler(configService.Object, tenantRepo.Object);
        var result = await handler.Handle(
            new UpdateTenantServiceVisibilityCommand(
                Guid.NewGuid(),
                new List<Guid>(),
                new List<Guid>(),
                new List<Guid>(),
                new List<Guid>()),
            CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        configService.Verify(
            c => c.UpdateServiceVisibilityAsync(It.IsAny<Guid>(), It.IsAny<ServicePrerequisiteVisibilityDto>(), It.IsAny<CancellationToken>()),
            Times.Never);
    }

    [Fact]
    public async Task RegionalConfigurationService_ShouldPersistRoundTrip_AndComputeGlobalHidingAcrossActiveTenants()
    {
        await using var context = CreateInMemoryContext();

        var tenantA = new Tenant { Id = Guid.NewGuid(), Code = "R1", Name = "Region I", IsActive = true, IsDeleted = false };
        var tenantB = new Tenant { Id = Guid.NewGuid(), Code = "R2", Name = "Region II", IsActive = true, IsDeleted = false };
        context.Tenants.AddRange(tenantA, tenantB);
        await context.SaveChangesAsync();

        var systemConfigRepo = new SystemConfigRepository(context);
        var unitOfWork = new Mock<IUnitOfWork>();
        unitOfWork.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .Returns((CancellationToken ct) => context.SaveChangesAsync(ct));

        var service = new RegionalConfigurationService(context, systemConfigRepo, unitOfWork.Object);

        var globalHiddenServiceId = Guid.NewGuid();
        var tenantAOnlyHiddenServiceId = Guid.NewGuid();
        var hiddenVariantId = Guid.NewGuid();
        var hiddenRequirementId = Guid.NewGuid();
        var hiddenNoteId = Guid.NewGuid();

        await service.UpdateServiceVisibilityAsync(
            tenantA.Id,
            new ServicePrerequisiteVisibilityDto
            {
                HiddenServiceIds = new List<Guid> { globalHiddenServiceId, tenantAOnlyHiddenServiceId, globalHiddenServiceId },
                HiddenVariantIds = new List<Guid> { hiddenVariantId },
                HiddenRequirementIds = new List<Guid> { hiddenRequirementId },
                HiddenNoteIds = new List<Guid> { hiddenNoteId },
            });

        await service.UpdateServiceVisibilityAsync(
            tenantB.Id,
            new ServicePrerequisiteVisibilityDto
            {
                HiddenServiceIds = new List<Guid> { globalHiddenServiceId },
                HiddenVariantIds = new List<Guid>(),
                HiddenRequirementIds = new List<Guid>(),
                HiddenNoteIds = new List<Guid>(),
            });

        var persistedA = await service.GetServiceVisibilityAsync(tenantA.Id);
        persistedA.HiddenServiceIds.Should().BeEquivalentTo(new[] { globalHiddenServiceId, tenantAOnlyHiddenServiceId });
        persistedA.HiddenVariantIds.Should().ContainSingle().Which.Should().Be(hiddenVariantId);
        persistedA.HiddenRequirementIds.Should().ContainSingle().Which.Should().Be(hiddenRequirementId);
        persistedA.HiddenNoteIds.Should().ContainSingle().Which.Should().Be(hiddenNoteId);

        var summary = await service.GetClientServiceVisibilitySummaryAsync();
        summary.GloballyHiddenServiceIds.Should().ContainSingle().Which.Should().Be(globalHiddenServiceId);
        summary.TenantVisibilityMap.Should().ContainKey(tenantA.Id);
        summary.TenantVisibilityMap.Should().ContainKey(tenantB.Id);
        summary.TenantVisibilityMap[tenantA.Id].HiddenServiceIds.Should().Contain(tenantAOnlyHiddenServiceId);
        summary.TenantVisibilityMap[tenantB.Id].HiddenServiceIds.Should().NotContain(tenantAOnlyHiddenServiceId);
    }

    [Fact]
    public async Task SubmitApplicationCommandHandler_ShouldRejectSubmission_WhenServiceOrVariantIsHiddenForTenant()
    {
        var tenantId = Guid.NewGuid();
        var regionId = Guid.NewGuid();
        var serviceId = Guid.NewGuid();
        var variantId = Guid.NewGuid();
        var userId = Guid.NewGuid();

        var mockApplicationRepo = new Mock<IApplicationFullRepository>();
        var mockApplicantRepo = new Mock<IApplicantRepository>();
        var mockServiceRepo = new Mock<IServiceRepository>();
        var mockFormRepo = new Mock<IFormRepository>();
        var mockFieldOfficeRepo = new Mock<IFieldOfficeRepository>();
        var mockTenantRepo = new Mock<ITenantRepository>();
        var mockScheduleRepo = new Mock<IScheduleRepository>();
        var mockUnitOfWork = new Mock<IUnitOfWork>();
        var mockCurrentUserService = new Mock<ICurrentUserService>();
        var mockElementRepo = new Mock<IServiceVariantElementRepository>();
        var mockUserRepo = new Mock<IUserRepository>();
        var mockUserAuthService = new Mock<IUserAuthorizationService>();
        var mockLogger = new Mock<ILogger<SubmitApplicationCommandHandler>>();
        var mockRegionalConfig = new Mock<IRegionalConfigurationService>();

        mockCurrentUserService.Setup(u => u.UserId).Returns(userId.ToString());
        mockUserAuthService.Setup(a => a.CanSubmitApplicationAsync(It.IsAny<CancellationToken>())).ReturnsAsync(true);
        mockTenantRepo.Setup(t => t.GetByIdAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Tenant { Id = tenantId, RegionId = regionId, Name = "NCR", IsActive = true });
        mockServiceRepo.Setup(s => s.GetByIdAsync(serviceId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Service { Id = serviceId, Name = "Radio Station License" });

        // Case 1: Service is hidden
        mockRegionalConfig.Setup(r => r.GetServiceVisibilityAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new ServicePrerequisiteVisibilityDto
            {
                HiddenServiceIds = new List<Guid> { serviceId },
            });

        var handler = new SubmitApplicationCommandHandler(
            mockApplicationRepo.Object,
            mockApplicantRepo.Object,
            mockServiceRepo.Object,
            mockFormRepo.Object,
            mockFieldOfficeRepo.Object,
            mockTenantRepo.Object,
            mockScheduleRepo.Object,
            mockUnitOfWork.Object,
            mockCurrentUserService.Object,
            mockElementRepo.Object,
            mockUserRepo.Object,
            mockUserAuthService.Object,
            mockLogger.Object,
            regionalConfigurationService: mockRegionalConfig.Object);

        var hiddenServiceResult = await handler.Handle(
            new SubmitApplicationCommand
            {
                TenantId = tenantId,
                ServiceId = serviceId,
                ServiceVariantId = variantId,
                IsDraft = false,
            },
            CancellationToken.None);

        hiddenServiceResult.Succeeded.Should().BeFalse();
        hiddenServiceResult.Message.Should().Contain("disabled or unavailable");

        // Case 2: Service visible, but selected Variant is hidden
        mockRegionalConfig.Setup(r => r.GetServiceVisibilityAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new ServicePrerequisiteVisibilityDto
            {
                HiddenVariantIds = new List<Guid> { variantId },
            });

        var hiddenVariantResult = await handler.Handle(
            new SubmitApplicationCommand
            {
                TenantId = tenantId,
                ServiceId = serviceId,
                ServiceVariantId = variantId,
                IsDraft = false,
            },
            CancellationToken.None);

        hiddenVariantResult.Succeeded.Should().BeFalse();
        hiddenVariantResult.Message.Should().Contain("currently disabled");
    }
}
