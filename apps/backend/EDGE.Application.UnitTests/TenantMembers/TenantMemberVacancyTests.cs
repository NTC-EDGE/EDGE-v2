using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.TenantMembers.Commands;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Infrastructure.Persistence;
using EDGE.Infrastructure.Persistence.Repositories;

namespace EDGE.Application.UnitTests.TenantMembers;

public class TenantMemberVacancyTests
{
    private static ApplicationDbContext CreateInMemoryContext()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase($"TenantMemberVacancyTests_{Guid.NewGuid()}")
            .Options;
        return new ApplicationDbContext(options);
    }

    [Fact]
    public async Task VacateValidator_ShouldRejectMissingReason_AndInvalidReassignmentPayload()
    {
        var validator = new VacateTenantMemberPositionCommandValidator();

        var missingReason = new VacateTenantMemberPositionCommand(
            Guid.NewGuid(),
            Guid.NewGuid(),
            "");
        (await validator.ValidateAsync(missingReason)).IsValid.Should().BeFalse();

        var invalidReassign = new VacateTenantMemberPositionCommand(
            Guid.NewGuid(),
            Guid.NewGuid(),
            "Promotion",
            ReassignInTenant: true);
        (await validator.ValidateAsync(invalidReassign)).IsValid.Should().BeFalse();

        var sameSeatReassign = new VacateTenantMemberPositionCommand(
            Guid.NewGuid(),
            Guid.Parse("11111111-1111-1111-1111-111111111111"),
            "Promotion",
            ReassignInTenant: true,
            TargetVacantMemberId: Guid.Parse("11111111-1111-1111-1111-111111111111"));
        (await validator.ValidateAsync(sameSeatReassign)).IsValid.Should().BeFalse();

        var validRelease = new VacateTenantMemberPositionCommand(
            Guid.NewGuid(),
            Guid.NewGuid(),
            "Transfer to Another Office / Region",
            Remarks: "SO No. 2026-101");
        (await validator.ValidateAsync(validRelease)).IsValid.Should().BeTrue();
    }

    [Fact]
    public async Task VacateCommand_ShouldMarkRegionalDirectorVacant_ClearMatchingSignatory_AndFilterOutFromActiveMembers()
    {
        await using var context = CreateInMemoryContext();

        var tenant = new Tenant { Id = Guid.NewGuid(), Code = "R4A", Name = "Region IV-A", IsActive = true };
        var rdRole = new Role { Id = Guid.NewGuid(), Key = "regional_director", Name = "Regional Director", TenantId = tenant.Id };
        var rdUser = new User { Id = Guid.NewGuid(), FirstName = "Juan", LastName = "Dela Cruz", Email = "juan.rd@ntc.gov.ph" };
        var rdSeat = new TenantMember
        {
            Id = Guid.NewGuid(),
            TenantId = tenant.Id,
            UserId = rdUser.Id,
            RoleId = rdRole.Id,
            Division = "Office of the Regional Director",
            Position = "Regional Director",
            JobTitle = "Director II",
            IsVacant = false,
        };

        context.Tenants.Add(tenant);
        context.Roles.Add(rdRole);
        context.Users.Add(rdUser);
        context.TenantMembers.Add(rdSeat);
        await context.SaveChangesAsync();

        var memberRepo = new TenantMemberRepository(context);
        var roleRepo = new Mock<IRoleRepository>();
        var userRepo = new Mock<IUserRepository>();
        var tenantCtx = new Mock<ITenantContextService>();
        var unitOfWork = new Mock<IUnitOfWork>();
        var regionalConfig = new Mock<IRegionalConfigurationService>();

        userRepo.Setup(r => r.GetByIdAsync(rdUser.Id, It.IsAny<CancellationToken>())).ReturnsAsync(rdUser);
        unitOfWork.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .Returns((CancellationToken ct) => context.SaveChangesAsync(ct));

        var savedConfig = new RegionalConfigurationDto
        {
            TenantId = tenant.Id,
            TenantCode = tenant.Code,
            TenantName = tenant.Name,
            ReportSignatories = new ReportSignatoriesDto
            {
                RegionalDirectorName = "Juan Dela Cruz",
                RegionalDirectorTitle = "Regional Director",
                ChiefEodName = "Maria Santos",
            },
        };
        regionalConfig.Setup(r => r.GetConfigurationAsync(tenant.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(savedConfig);
        regionalConfig.Setup(r => r.UpdateConfigurationAsync(It.IsAny<RegionalConfigurationDto>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((RegionalConfigurationDto dto, CancellationToken _) => dto);

        var handler = new VacateTenantMemberPositionCommandHandler(
            memberRepo,
            roleRepo.Object,
            userRepo.Object,
            tenantCtx.Object,
            unitOfWork.Object,
            regionalConfigurationService: regionalConfig.Object);

        var result = await handler.Handle(
            new VacateTenantMemberPositionCommand(
                tenant.Id,
                rdSeat.Id,
                "Transfer to Another Office / Region",
                "Transferred to Central Office",
                ClearMatchingRegionalSignatory: true,
                ReassignInTenant: false),
            CancellationToken.None);

        result.VacatedPosition.IsVacant.Should().BeTrue();
        result.VacatedPosition.UserId.Should().BeNull();
        result.VacatedPosition.PreviousOccupantName.Should().Be("Juan Dela Cruz");
        result.VacatedPosition.VacatedReason.Should().Be("Transfer to Another Office / Region");
        result.ClearedSignatorySlots.Should().ContainSingle().Which.Should().Be("Regional Director");
        savedConfig.ReportSignatories!.RegionalDirectorName.Should().BeEmpty();
        savedConfig.ReportSignatories.ChiefEodName.Should().Be("Maria Santos");

        // Active-only query (used by staff pickers) must exclude the vacant seat
        var activeMembers = await memberRepo.GetMembersByTenantAsync(tenant.Id, includeVacant: false);
        activeMembers.Should().BeEmpty();

        // Admin query with includeVacant=true must include the vacant seat
        var allPositions = await memberRepo.GetMembersByTenantAsync(tenant.Id, includeVacant: true);
        allPositions.Should().ContainSingle().Which.IsVacant.Should().BeTrue();
    }

    [Fact]
    public async Task FillVacantPosition_ShouldPromoteExistingEmployee_AndAutomaticallyVacatePreviousSeat()
    {
        await using var context = CreateInMemoryContext();

        var tenant = new Tenant { Id = Guid.NewGuid(), Code = "NCR", Name = "NCR Regional Office", IsActive = true };
        var rdRole = new Role { Id = Guid.NewGuid(), Key = "regional_director", Name = "Regional Director", TenantId = tenant.Id };
        var eodRole = new Role { Id = Guid.NewGuid(), Key = "chief_of_eod", Name = "Chief of EOD", TenantId = tenant.Id };
        var chiefUser = new User { Id = Guid.NewGuid(), FirstName = "Maria", LastName = "Santos", Email = "maria.eod@ntc.gov.ph" };

        var vacantRdSeat = new TenantMember
        {
            Id = Guid.NewGuid(),
            TenantId = tenant.Id,
            UserId = null,
            RoleId = rdRole.Id,
            Division = "Office of the Regional Director",
            Position = "Regional Director",
            IsVacant = true,
            VacatedReason = "Retirement",
            PreviousOccupantName = "Juan Dela Cruz",
        };
        var occupiedEodSeat = new TenantMember
        {
            Id = Guid.NewGuid(),
            TenantId = tenant.Id,
            UserId = chiefUser.Id,
            RoleId = eodRole.Id,
            Division = "Enforcement & Operations Division",
            Position = "Chief of EOD",
            IsVacant = false,
        };

        context.Tenants.Add(tenant);
        context.Roles.AddRange(rdRole, eodRole);
        context.Users.Add(chiefUser);
        context.TenantMembers.AddRange(vacantRdSeat, occupiedEodSeat);
        await context.SaveChangesAsync();

        var memberRepo = new TenantMemberRepository(context);
        var roleRepo = new Mock<IRoleRepository>();
        var userRepo = new Mock<IUserRepository>();
        var tenantCtx = new Mock<ITenantContextService>();
        var unitOfWork = new Mock<IUnitOfWork>();

        userRepo.Setup(r => r.GetByIdAsync(chiefUser.Id, It.IsAny<CancellationToken>())).ReturnsAsync(chiefUser);
        unitOfWork.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .Returns((CancellationToken ct) => context.SaveChangesAsync(ct));

        var handler = new FillVacantPositionCommandHandler(
            memberRepo,
            roleRepo.Object,
            userRepo.Object,
            tenantCtx.Object,
            unitOfWork.Object);

        var result = await handler.Handle(
            new FillVacantPositionCommand(
                tenant.Id,
                vacantRdSeat.Id,
                chiefUser.Id,
                VacatePreviousSeatIfInSameTenant: true,
                PreviousSeatVacateReason: "Promotion",
                Designation: "OIC-Regional Director"),
            CancellationToken.None);

        result.FilledPosition.IsVacant.Should().BeFalse();
        result.FilledPosition.UserId.Should().Be(chiefUser.Id);
        result.FilledPosition.Designation.Should().Be("OIC-Regional Director");

        result.VacatedPreviousPosition.Should().NotBeNull();
        result.VacatedPreviousPosition!.Id.Should().Be(occupiedEodSeat.Id);
        result.VacatedPreviousPosition.IsVacant.Should().BeTrue();
        result.VacatedPreviousPosition.UserId.Should().BeNull();
        result.VacatedPreviousPosition.PreviousOccupantName.Should().Be("Maria Santos");
        result.VacatedPreviousPosition.VacatedReason.Should().Be("Promotion");
    }

    [Fact]
    public async Task VacateWithReassignToNewPosition_ShouldLeaveOldSeatVacant_AndCreateNewOccupiedSeat()
    {
        await using var context = CreateInMemoryContext();

        var tenant = new Tenant { Id = Guid.NewGuid(), Code = "R7", Name = "Region VII", IsActive = true };
        var evalRole = new Role { Id = Guid.NewGuid(), Key = "evaluator", Name = "Evaluator", TenantId = tenant.Id };
        var chiefRole = new Role { Id = Guid.NewGuid(), Key = "chief_of_eod", Name = "Chief of EOD", TenantId = tenant.Id };
        var staffUser = new User { Id = Guid.NewGuid(), FirstName = "Pedro", LastName = "Reyes", Email = "pedro@ntc.gov.ph" };

        var oldSeat = new TenantMember
        {
            Id = Guid.NewGuid(),
            TenantId = tenant.Id,
            UserId = staffUser.Id,
            RoleId = evalRole.Id,
            Division = "Licensing Division",
            Position = "Engineer III",
            IsVacant = false,
        };

        context.Tenants.Add(tenant);
        context.Roles.AddRange(evalRole, chiefRole);
        context.Users.Add(staffUser);
        context.TenantMembers.Add(oldSeat);
        await context.SaveChangesAsync();

        var memberRepo = new TenantMemberRepository(context);
        var roleRepo = new Mock<IRoleRepository>();
        var userRepo = new Mock<IUserRepository>();
        var tenantCtx = new Mock<ITenantContextService>();
        var unitOfWork = new Mock<IUnitOfWork>();

        roleRepo.Setup(r => r.GetByIdAsync(chiefRole.Id, It.IsAny<CancellationToken>())).ReturnsAsync(chiefRole);
        userRepo.Setup(r => r.GetByIdAsync(staffUser.Id, It.IsAny<CancellationToken>())).ReturnsAsync(staffUser);
        unitOfWork.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .Returns((CancellationToken ct) => context.SaveChangesAsync(ct));

        var handler = new VacateTenantMemberPositionCommandHandler(
            memberRepo,
            roleRepo.Object,
            userRepo.Object,
            tenantCtx.Object,
            unitOfWork.Object);

        var result = await handler.Handle(
            new VacateTenantMemberPositionCommand(
                tenant.Id,
                oldSeat.Id,
                "Promotion",
                Remarks: "Promoted to Chief of EOD",
                ClearMatchingRegionalSignatory: false,
                ReassignInTenant: true,
                NewRoleId: chiefRole.Id,
                NewDivision: "Enforcement & Operations Division",
                NewPosition: "Chief of EOD"),
            CancellationToken.None);

        result.VacatedPosition.IsVacant.Should().BeTrue();
        result.VacatedPosition.UserId.Should().BeNull();
        result.VacatedPosition.Position.Should().Be("Engineer III");

        result.ReassignedPosition.Should().NotBeNull();
        result.ReassignedPosition!.IsVacant.Should().BeFalse();
        result.ReassignedPosition.UserId.Should().Be(staffUser.Id);
        result.ReassignedPosition.Position.Should().Be("Chief of EOD");
        result.ReassignedPosition.RoleId.Should().Be(chiefRole.Id);

        var allPositions = await memberRepo.GetMembersByTenantAsync(tenant.Id, includeVacant: true);
        allPositions.Should().HaveCount(2);
        allPositions.Count(p => p.IsVacant).Should().Be(1);
        allPositions.Count(p => !p.IsVacant).Should().Be(1);
    }
}
