using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Moq;
using Xunit;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.TenantMembers.Commands;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.UnitTests.TenantMembers;

public class ReassignMemberFieldOfficeCommandHandlerTests
{
    private readonly Mock<ITenantMemberRepository> _memberRepo = new();
    private readonly Mock<IFieldOfficeRepository> _fieldOfficeRepo = new();
    private readonly Mock<ITenantContextService> _tenantContext = new();
    private readonly Mock<IUnitOfWork> _unitOfWork = new();
    private readonly Mock<IUserActivityService> _activityService = new();
    private readonly ReassignMemberFieldOfficeCommandHandler _handler;

    public ReassignMemberFieldOfficeCommandHandlerTests()
    {
        _handler = new ReassignMemberFieldOfficeCommandHandler(
            _memberRepo.Object,
            _fieldOfficeRepo.Object,
            _tenantContext.Object,
            _unitOfWork.Object,
            _activityService.Object);
    }

    [Fact]
    public async Task Handle_ValidSameTenantReassignment_UpdatesFieldOfficeAndLogsActivity()
    {
        var tenantId = Guid.NewGuid();
        var memberId = Guid.NewGuid();
        var userId = Guid.NewGuid();
        var oldOfficeId = Guid.NewGuid();
        var newOfficeId = Guid.NewGuid();

        var oldOffice = new FieldOffice
        {
            Id = oldOfficeId,
            TenantId = tenantId,
            Name = "Regional Main Office",
            Category = FieldOfficeCategory.Main,
            IsActive = true
        };
        var newOffice = new FieldOffice
        {
            Id = newOfficeId,
            TenantId = tenantId,
            Name = "Field Office 1 - Batangas",
            Category = FieldOfficeCategory.Extension,
            IsActive = true
        };
        var member = new TenantMember
        {
            Id = memberId,
            TenantId = tenantId,
            UserId = userId,
            RoleId = Guid.NewGuid(),
            FieldOfficeId = oldOfficeId,
            FieldOffice = oldOffice,
            Division = "Licensing",
            Position = "Evaluator",
            User = new User { Id = userId, FirstName = "Juan", LastName = "Dela Cruz", Email = "juan@ntc.gov.ph" },
            Role = new Role { Id = Guid.NewGuid(), Key = "evaluator", Name = "Evaluator" },
            Tenant = new Tenant { Id = tenantId, Name = "NTC Region IV-A" }
        };

        _memberRepo.Setup(r => r.GetByIdAsync(memberId, It.IsAny<CancellationToken>())).ReturnsAsync(member);
        _fieldOfficeRepo.Setup(r => r.GetByIdAsync(newOfficeId, It.IsAny<CancellationToken>())).ReturnsAsync(newOffice);
        _fieldOfficeRepo.Setup(r => r.GetByTenantIdAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<FieldOffice> { oldOffice, newOffice });

        var command = new ReassignMemberFieldOfficeCommand(
            TenantId: tenantId,
            MemberId: memberId,
            TargetFieldOfficeId: newOfficeId,
            Reason: "Operational Reassignment",
            Remarks: "RSO 2026-15");

        var result = await _handler.Handle(command, CancellationToken.None);

        member.FieldOfficeId.Should().Be(newOfficeId);
        result.PreviousFieldOfficeId.Should().Be(oldOfficeId);
        result.PreviousFieldOfficeName.Should().Be("Regional Main Office");
        result.NewFieldOfficeId.Should().Be(newOfficeId);
        result.NewFieldOfficeName.Should().Be("Field Office 1 - Batangas");
        result.WasOfficerInChargeOfPreviousOffice.Should().BeFalse();

        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
        _activityService.Verify(a => a.LogActivityAsync(
            "EmployeeFieldOfficeReassigned",
            It.Is<string>(msg =>
                msg.Contains("Juan Dela Cruz") &&
                msg.Contains("Regional Main Office") &&
                msg.Contains("Field Office 1 - Batangas") &&
                msg.Contains("RSO 2026-15")),
            It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Handle_CrossTenantCaller_ThrowsUnauthorizedAccessException()
    {
        var tenantId = Guid.NewGuid();
        _tenantContext
            .Setup(t => t.EnsureUserActiveMemberAsync(tenantId, It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ThrowsAsync(new UnauthorizedAccessException("Cross-tenant access denied."));

        var command = new ReassignMemberFieldOfficeCommand(tenantId, Guid.NewGuid(), Guid.NewGuid());

        Func<Task> act = () => _handler.Handle(command, CancellationToken.None);
        await act.Should().ThrowAsync<UnauthorizedAccessException>();
    }

    [Fact]
    public async Task Handle_TargetOfficeInAnotherTenant_ThrowsInvalidOperationException()
    {
        var tenantA = Guid.NewGuid();
        var tenantB = Guid.NewGuid();
        var memberId = Guid.NewGuid();
        var targetOfficeId = Guid.NewGuid();

        var member = new TenantMember
        {
            Id = memberId,
            TenantId = tenantA,
            UserId = Guid.NewGuid(),
            FieldOfficeId = Guid.NewGuid()
        };
        var otherTenantOffice = new FieldOffice
        {
            Id = targetOfficeId,
            TenantId = tenantB,
            Name = "Other Region Office",
            IsActive = true
        };

        _memberRepo.Setup(r => r.GetByIdAsync(memberId, It.IsAny<CancellationToken>())).ReturnsAsync(member);
        _fieldOfficeRepo.Setup(r => r.GetByIdAsync(targetOfficeId, It.IsAny<CancellationToken>())).ReturnsAsync(otherTenantOffice);

        Func<Task> act = () => _handler.Handle(
            new ReassignMemberFieldOfficeCommand(tenantA, memberId, targetOfficeId),
            CancellationToken.None);

        await act.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*does not belong to your regional tenant*");
    }

    [Fact]
    public async Task Handle_InactiveTargetOffice_ThrowsInvalidOperationException()
    {
        var tenantId = Guid.NewGuid();
        var memberId = Guid.NewGuid();
        var inactiveOfficeId = Guid.NewGuid();

        var member = new TenantMember
        {
            Id = memberId,
            TenantId = tenantId,
            UserId = Guid.NewGuid(),
            FieldOfficeId = Guid.NewGuid()
        };
        var inactiveOffice = new FieldOffice
        {
            Id = inactiveOfficeId,
            TenantId = tenantId,
            Name = "Closed Branch",
            IsActive = false
        };

        _memberRepo.Setup(r => r.GetByIdAsync(memberId, It.IsAny<CancellationToken>())).ReturnsAsync(member);
        _fieldOfficeRepo.Setup(r => r.GetByIdAsync(inactiveOfficeId, It.IsAny<CancellationToken>())).ReturnsAsync(inactiveOffice);

        Func<Task> act = () => _handler.Handle(
            new ReassignMemberFieldOfficeCommand(tenantId, memberId, inactiveOfficeId),
            CancellationToken.None);

        await act.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*inactive field office*");
    }

    [Fact]
    public async Task Handle_SameFieldOffice_ThrowsInvalidOperationException()
    {
        var tenantId = Guid.NewGuid();
        var memberId = Guid.NewGuid();
        var sameOfficeId = Guid.NewGuid();

        var office = new FieldOffice { Id = sameOfficeId, TenantId = tenantId, Name = "Main", IsActive = true };
        var member = new TenantMember { Id = memberId, TenantId = tenantId, UserId = Guid.NewGuid(), FieldOfficeId = sameOfficeId };

        _memberRepo.Setup(r => r.GetByIdAsync(memberId, It.IsAny<CancellationToken>())).ReturnsAsync(member);
        _fieldOfficeRepo.Setup(r => r.GetByIdAsync(sameOfficeId, It.IsAny<CancellationToken>())).ReturnsAsync(office);

        Func<Task> act = () => _handler.Handle(
            new ReassignMemberFieldOfficeCommand(tenantId, memberId, sameOfficeId),
            CancellationToken.None);

        await act.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*already assigned*");
    }

    [Fact]
    public async Task Handle_VacantPosition_ThrowsInvalidOperationException()
    {
        var tenantId = Guid.NewGuid();
        var memberId = Guid.NewGuid();

        var vacantSeat = new TenantMember
        {
            Id = memberId,
            TenantId = tenantId,
            UserId = null,
            IsVacant = true
        };

        _memberRepo.Setup(r => r.GetByIdAsync(memberId, It.IsAny<CancellationToken>())).ReturnsAsync(vacantSeat);

        Func<Task> act = () => _handler.Handle(
            new ReassignMemberFieldOfficeCommand(tenantId, memberId, Guid.NewGuid()),
            CancellationToken.None);

        await act.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*vacant*");
    }

    [Fact]
    public async Task Handle_OfficerInChargeOfPreviousOffice_SucceedsAndReportsOicWarning()
    {
        var tenantId = Guid.NewGuid();
        var memberId = Guid.NewGuid();
        var oldOfficeId = Guid.NewGuid();
        var newOfficeId = Guid.NewGuid();

        var oldOffice = new FieldOffice
        {
            Id = oldOfficeId,
            TenantId = tenantId,
            Name = "Field Office 1",
            OfficerInChargeId = memberId,
            IsActive = true
        };
        var newOffice = new FieldOffice
        {
            Id = newOfficeId,
            TenantId = tenantId,
            Name = "Field Office 2",
            IsActive = true
        };
        var member = new TenantMember
        {
            Id = memberId,
            TenantId = tenantId,
            UserId = Guid.NewGuid(),
            FieldOfficeId = oldOfficeId,
            FieldOffice = oldOffice,
            User = new User { FirstName = "Maria", LastName = "Santos", Email = "maria@ntc.gov.ph" },
            Role = new Role { Key = "evaluator", Name = "Evaluator" }
        };

        _memberRepo.Setup(r => r.GetByIdAsync(memberId, It.IsAny<CancellationToken>())).ReturnsAsync(member);
        _fieldOfficeRepo.Setup(r => r.GetByIdAsync(newOfficeId, It.IsAny<CancellationToken>())).ReturnsAsync(newOffice);
        _fieldOfficeRepo.Setup(r => r.GetByTenantIdAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<FieldOffice> { oldOffice, newOffice });

        var result = await _handler.Handle(
            new ReassignMemberFieldOfficeCommand(tenantId, memberId, newOfficeId),
            CancellationToken.None);

        result.WasOfficerInChargeOfPreviousOffice.Should().BeTrue();
        result.PreviousOicFieldOfficeName.Should().Be("Field Office 1");
        result.NewFieldOfficeId.Should().Be(newOfficeId);
    }

    [Fact]
    public async Task Validator_RejectsEmptyIdsAndOverlongReasonOrRemarks()
    {
        var validator = new ReassignMemberFieldOfficeCommandValidator();
        var invalid = new ReassignMemberFieldOfficeCommand(
            Guid.Empty,
            Guid.Empty,
            Guid.Empty,
            new string('A', 151),
            new string('B', 501));

        var validation = await validator.ValidateAsync(invalid);

        validation.IsValid.Should().BeFalse();
        validation.Errors.Should().Contain(e => e.PropertyName == "TenantId");
        validation.Errors.Should().Contain(e => e.PropertyName == "MemberId");
        validation.Errors.Should().Contain(e => e.PropertyName == "TargetFieldOfficeId");
        validation.Errors.Should().Contain(e => e.PropertyName == "Reason");
        validation.Errors.Should().Contain(e => e.PropertyName == "Remarks");
    }
}
