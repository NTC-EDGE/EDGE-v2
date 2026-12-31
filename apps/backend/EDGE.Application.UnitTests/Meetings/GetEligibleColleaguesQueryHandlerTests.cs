using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Moq;
using Xunit;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Meetings.Queries.GetEligibleColleagues;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.UnitTests.Meetings;

public class GetEligibleColleaguesQueryHandlerTests
{
    private readonly Mock<IUserRepository> _userRepositoryMock = new();
    private readonly Mock<ITenantMemberRepository> _tenantMemberRepositoryMock = new();
    private readonly Mock<ITenantRepository> _tenantRepositoryMock = new();
    private readonly Mock<IRoleRepository> _roleRepositoryMock = new();
    private readonly Mock<ICurrentUserService> _currentUserServiceMock = new();

    private readonly GetEligibleColleaguesQueryHandler _handler;

    public GetEligibleColleaguesQueryHandlerTests()
    {
        _handler = new GetEligibleColleaguesQueryHandler(
            _userRepositoryMock.Object,
            _tenantMemberRepositoryMock.Object,
            _tenantRepositoryMock.Object,
            _roleRepositoryMock.Object,
            _currentUserServiceMock.Object);
    }

    [Fact]
    public async Task Handle_ShouldRejectClientUser_WithUnauthorizedAccessException()
    {
        var clientUserId = Guid.NewGuid();
        var clientUser = new User { Id = clientUserId, FirstName = "Public", LastName = "Client" };

        _userRepositoryMock
            .Setup(r => r.ResolveCurrentUserAsync(_currentUserServiceMock.Object, It.IsAny<CancellationToken>()))
            .ReturnsAsync(clientUser);
        _tenantMemberRepositoryMock
            .Setup(r => r.GetMembersByUserAsync(clientUserId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember>());

        var act = async () => await _handler.Handle(new GetEligibleColleaguesQuery(), CancellationToken.None);

        await act.Should().ThrowAsync<UnauthorizedAccessException>();
    }

    [Fact]
    public async Task Handle_ShouldClampTargetTenantToCallerRegion_WhenScopeIsIntraRegional()
    {
        var callerId = Guid.NewGuid();
        var regionAId = Guid.NewGuid();
        var regionBId = Guid.NewGuid();

        var regionA = new Tenant { Id = regionAId, Name = "Region I", Code = "R1", IsActive = true };
        var regionB = new Tenant { Id = regionBId, Name = "Region II", Code = "R2", IsActive = true };
        var caller = new User { Id = callerId, FirstName = "Ana", LastName = "Evaluator" };
        var peer = new User { Id = Guid.NewGuid(), FirstName = "Ben", LastName = "Accountant", Email = "ben@ntc.gov.ph" };
        var accountantRole = new Role { Id = Guid.NewGuid(), Key = "accountant", Name = "Accountant" };

        _userRepositoryMock
            .Setup(r => r.ResolveCurrentUserAsync(_currentUserServiceMock.Object, It.IsAny<CancellationToken>()))
            .ReturnsAsync(caller);
        _tenantMemberRepositoryMock
            .Setup(r => r.GetMembersByUserAsync(callerId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = callerId, TenantId = regionAId, Tenant = regionA, Role = new Role { Key = "evaluator", Name = "Evaluator" } }
            });
        _tenantRepositoryMock
            .Setup(r => r.GetAllAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<Tenant> { regionA, regionB });
        _roleRepositoryMock
            .Setup(r => r.GetAllAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<Role> { accountantRole });

        Guid? capturedTargetTenantId = null;
        string? capturedRoleFilter = null;
        _userRepositoryMock
            .Setup(r => r.GetEligibleColleagueMembershipsAsync(
                It.IsAny<Guid?>(),
                It.IsAny<Guid?>(),
                It.IsAny<string?>(),
                It.IsAny<string?>(),
                It.IsAny<Guid?>(),
                It.IsAny<Guid?>(),
                It.IsAny<int>(),
                It.IsAny<int>(),
                It.IsAny<CancellationToken>()))
            .Callback<Guid?, Guid?, string?, string?, Guid?, Guid?, int, int, CancellationToken>(
                (tId, _, role, _, _, _, _, _, _) =>
                {
                    capturedTargetTenantId = tId;
                    capturedRoleFilter = role;
                })
            .ReturnsAsync((new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = peer.Id, User = peer, TenantId = regionAId, Tenant = regionA, RoleId = accountantRole.Id, Role = accountantRole }
            }, 1));

        // Caller tries to pass Region B while Scope is IntraRegional -> must clamp to Region A!
        var result = await _handler.Handle(
            new GetEligibleColleaguesQuery(
                Scope: ConversationScope.IntraRegional,
                TargetTenantId: regionBId,
                Role: "accountant"),
            CancellationToken.None);

        capturedTargetTenantId.Should().Be(regionAId);
        capturedRoleFilter.Should().Be("accountant");
        result.CallerTenantId.Should().Be(regionAId);
        result.AvailableRegions.Should().ContainSingle(r => r.TenantId == regionAId);
        result.AvailableRoles.Should().Contain(r => r.Key == "accountant");
        result.AvailableRoles.Should().Contain(r => r.Key == "cashier");
        result.AvailableRoles.Should().Contain(r => r.Key == "regional_director" && r.ShortLabel == "RD");
        result.Items.Should().ContainSingle(i => i.UserId == peer.Id && i.RoleKey == "accountant");
    }

    [Fact]
    public async Task Handle_ShouldAllowCrossRegionFiltering_WhenScopeIsInterRegional()
    {
        var callerId = Guid.NewGuid();
        var regionAId = Guid.NewGuid();
        var regionBId = Guid.NewGuid();

        var regionA = new Tenant { Id = regionAId, Name = "Region I", Code = "R1", IsActive = true };
        var regionB = new Tenant { Id = regionBId, Name = "NCR Regional Office", Code = "NCR", IsActive = true };
        var caller = new User { Id = callerId, FirstName = "Carlo", LastName = "Cashier" };
        var rdUser = new User { Id = Guid.NewGuid(), FirstName = "Dir", LastName = "Santos", Email = "rd@ntc.gov.ph" };
        var rdRole = new Role { Id = Guid.NewGuid(), Key = "regional_director", Name = "Regional Director" };

        _userRepositoryMock
            .Setup(r => r.ResolveCurrentUserAsync(_currentUserServiceMock.Object, It.IsAny<CancellationToken>()))
            .ReturnsAsync(caller);
        _tenantMemberRepositoryMock
            .Setup(r => r.GetMembersByUserAsync(callerId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = callerId, TenantId = regionAId, Tenant = regionA, Role = new Role { Key = "cashier", Name = "Cashier" } }
            });
        _tenantRepositoryMock
            .Setup(r => r.GetAllAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<Tenant> { regionA, regionB });
        _roleRepositoryMock
            .Setup(r => r.GetAllAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<Role> { rdRole });

        Guid? capturedTargetTenantId = null;
        _userRepositoryMock
            .Setup(r => r.GetEligibleColleagueMembershipsAsync(
                It.IsAny<Guid?>(),
                It.IsAny<Guid?>(),
                It.IsAny<string?>(),
                It.IsAny<string?>(),
                It.IsAny<Guid?>(),
                It.IsAny<Guid?>(),
                It.IsAny<int>(),
                It.IsAny<int>(),
                It.IsAny<CancellationToken>()))
            .Callback<Guid?, Guid?, string?, string?, Guid?, Guid?, int, int, CancellationToken>(
                (tId, _, _, _, _, _, _, _, _) => capturedTargetTenantId = tId)
            .ReturnsAsync((new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = rdUser.Id, User = rdUser, TenantId = regionBId, Tenant = regionB, RoleId = rdRole.Id, Role = rdRole }
            }, 1));

        var result = await _handler.Handle(
            new GetEligibleColleaguesQuery(
                Scope: ConversationScope.InterRegional,
                TargetTenantId: regionBId,
                Role: "rd"),
            CancellationToken.None);

        capturedTargetTenantId.Should().Be(regionBId);
        result.AvailableRegions.Should().HaveCount(2);
        result.AvailableRegions[0].TenantCode.Should().Be("NCR");
        result.Items.Should().ContainSingle(i => i.UserId == rdUser.Id && i.TenantId == regionBId);
    }
}
