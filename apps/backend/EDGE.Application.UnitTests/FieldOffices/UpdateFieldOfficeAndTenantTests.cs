using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Moq;
using Xunit;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.FieldOffices.Commands.UpdateFieldOffice;
using EDGE.Application.Tenants.Commands;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.UnitTests.FieldOffices;

public class UpdateFieldOfficeAndTenantTests
{
    [Fact]
    public async Task UpdateFieldOffice_ShouldPreserveIsActive_WhenIsActiveIsNull()
    {
        var tenantId = Guid.NewGuid();
        var officeId = Guid.NewGuid();
        var regionId = Guid.NewGuid();
        var oicId = Guid.NewGuid();

        var existing = new FieldOffice
        {
            Id = officeId,
            TenantId = tenantId,
            Name = "Cagayan de Oro Main",
            Code = "CDO-MAIN",
            Category = FieldOfficeCategory.Main,
            RegionId = regionId,
            ProvinceId = Guid.NewGuid(),
            Address = "Kauswagan, CDO",
            ContactPhone = "(088) 856-1234",
            ContactEmail = "cdo@ntc.gov.ph",
            OfficerInChargeId = oicId,
            IsActive = true,
            AllowSpectrumInspection = true,
            AllowPermitIssuance = true,
            AllowComplaintReception = false
        };

        var repoMock = new Mock<IFieldOfficeRepository>();
        repoMock.Setup(r => r.GetByIdAsync(officeId, It.IsAny<CancellationToken>())).ReturnsAsync(existing);

        var geoMock = new Mock<IGeographicRepository>();
        geoMock.Setup(g => g.GetRegionByIdAsync(regionId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Region { Id = regionId, Name = "Region X", Code = "10" });

        var memberMock = new Mock<ITenantMemberRepository>();
        memberMock.Setup(m => m.GetByIdAsync(oicId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new TenantMember
            {
                Id = oicId,
                User = new User { FirstName = "Maria", LastName = "Santos", Email = "maria@ntc.gov.ph" }
            });

        var uowMock = new Mock<IUnitOfWork>();
        var handler = new UpdateFieldOfficeCommandHandler(
            repoMock.Object,
            geoMock.Object,
            memberMock.Object,
            uowMock.Object);

        // Omit IsActive (null) and pass Guid.Empty for ProvinceId to clear it
        var result = await handler.Handle(new UpdateFieldOfficeCommand(
            Id: officeId,
            TenantId: tenantId,
            Name: "Cagayan de Oro Main Office",
            Code: "CDO-MAIN",
            Category: FieldOfficeCategory.Main,
            Description: "Updated description",
            RegionId: regionId,
            ProvinceId: Guid.Empty,
            Address: "Kauswagan Highway, CDO",
            ContactPhone: "(088) 856-9999",
            ContactEmail: "cdo.updated@ntc.gov.ph",
            OfficerInChargeId: oicId,
            IsActive: null,
            AllowSpectrumInspection: true,
            AllowPermitIssuance: true,
            AllowComplaintReception: false
        ), CancellationToken.None);

        result.Should().NotBeNull();
        result!.IsActive.Should().BeTrue("omitting IsActive must preserve existing active status");
        result.ProvinceId.Should().BeNull("Guid.Empty should clear ProvinceId");
        result.OfficerInChargeName.Should().Be("Maria Santos");
        result.OfficerInChargeEmail.Should().Be("maria@ntc.gov.ph");
        result.Description.Should().Be("Updated description");
        uowMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task UpdateTenant_ShouldEnforceActiveTenantMembershipAndPersistFields()
    {
        var tenantId = Guid.NewGuid();
        var regionId = Guid.NewGuid();
        var tenant = new Tenant
        {
            Id = tenantId,
            Name = "NTC Region X",
            Code = "NTC-R10",
            Description = "Old description",
            IsActive = true,
            RegionId = regionId
        };

        var tenantRepoMock = new Mock<ITenantRepository>();
        tenantRepoMock.Setup(r => r.GetByIdAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(tenant);
        tenantRepoMock.Setup(r => r.GetByCodeAsync("NTC-R10", It.IsAny<CancellationToken>())).ReturnsAsync(tenant);

        var uowMock = new Mock<IUnitOfWork>();
        var tenantContextMock = new Mock<ITenantContextService>();
        tenantContextMock
            .Setup(c => c.EnsureUserActiveMemberAsync(tenantId, It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);

        var handler = new UpdateTenantCommandHandler(
            tenantRepoMock.Object,
            uowMock.Object,
            tenantContextMock.Object);

        var result = await handler.Handle(new UpdateTenantCommand(
            Id: tenantId,
            Name: "NTC Region X - Northern Mindanao",
            Code: "NTC-R10",
            Description: "Regional Office X Headquarters",
            IsActive: true,
            RegionId: regionId
        ), CancellationToken.None);

        result.Name.Should().Be("NTC Region X - Northern Mindanao");
        result.Description.Should().Be("Regional Office X Headquarters");
        result.IsActive.Should().BeTrue();
        tenantContextMock.Verify(
            c => c.EnsureUserActiveMemberAsync(tenantId, It.IsAny<string>(), It.IsAny<CancellationToken>()),
            Times.Once);
        uowMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }
}
