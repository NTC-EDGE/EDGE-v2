using System;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Moq;
using Xunit;
using EDGE.Application.Applications.Commands.ReturnOp;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.UnitTests.Applications;

public class ReturnOpCommandHandlerTests
{
    private readonly Mock<IApplicationFullRepository> _repositoryMock = new();
    private readonly Mock<IUnitOfWork> _unitOfWorkMock = new();
    private readonly Mock<ICurrentUserService> _currentUserServiceMock = new();
    private readonly Mock<IUserRepository> _userRepositoryMock = new();
    private readonly ReturnOpCommandHandler _handler;

    public ReturnOpCommandHandlerTests()
    {
        _userRepositoryMock
            .Setup(u => u.GetStaffUserContextAsync(It.IsAny<string?>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((string? id, string defaultRole, CancellationToken _) => new StaffUserContext(null, "Test Staff", defaultRole));

        _handler = new ReturnOpCommandHandler(
            _repositoryMock.Object,
            _unitOfWorkMock.Object,
            _currentUserServiceMock.Object,
            _userRepositoryMock.Object);
    }

    [Fact]
    public async Task Handle_ShouldReturnFail_WhenOpNotFound()
    {
        // Arrange
        var command = new ReturnOpCommand(Guid.NewGuid(), "Incomplete requirements", ReturnTarget.Accountant);

        _repositoryMock
            .Setup(r => r.GetOpByIdAsync(command.OpId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((OrderOfPayment?)null);

        // Act
        var result = await _handler.Handle(command, CancellationToken.None);

        // Assert
        result.Succeeded.Should().BeFalse();
        result.Message.Should().Be("Order of Payment not found.");
    }

    [Fact]
    public async Task Handle_ShouldSetApplicationToReturnedForOp_AndPreserveSavedSoaNotes_WhenReturnToAccountant()
    {
        // Arrange
        var appId = Guid.NewGuid();
        var savedNoteId = Guid.NewGuid();
        const string savedSoaNote = "<i>Official Region VII SOA Note</i>";
        var soa = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            ApplicationId = appId,
            Status = SoaStatus.Approved,
            SoaNoteId = savedNoteId,
            Remarks = savedSoaNote
        };
        var op = new OrderOfPayment
        {
            Id = Guid.NewGuid(),
            ApplicationId = appId,
            Status = OpStatus.Billed,
            StatementOfAccount = soa
        };
        var app = new Domain.Entities.Application
        {
            Id = appId,
            Status = ApplicationStatus.PendingPayment
        };

        var command = new ReturnOpCommand(op.Id, "Fix billing line items", ReturnTarget.Accountant);

        _repositoryMock
            .Setup(r => r.GetOpByIdAsync(op.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(op);
        _repositoryMock
            .Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(app);

        // Act
        var result = await _handler.Handle(command, CancellationToken.None);

        // Assert
        result.Succeeded.Should().BeTrue();
        op.Status.Should().Be(OpStatus.Returned);
        op.Remarks.Should().Be("Fix billing line items");
        soa.Status.Should().Be(SoaStatus.ForOrderOfPayment);
        soa.Remarks.Should().Be(savedSoaNote);
        soa.SoaNoteId.Should().Be(savedNoteId);
        app.Status.Should().Be(ApplicationStatus.ReturnedForOp);

        _repositoryMock.Verify(r => r.AddOpHistoryAsync(It.Is<OpHistory>(h => h.ToStatus == OpStatus.Returned), It.IsAny<CancellationToken>()), Times.Once);
        _repositoryMock.Verify(r => r.AddApplicationHistoryAsync(It.Is<ApplicationHistory>(h => h.ToStatus == ApplicationStatus.ReturnedForOp), It.IsAny<CancellationToken>()), Times.Once);
        _unitOfWorkMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldSetApplicationToReturnedForEvaluation_AndPreserveSavedSoaNotes_WhenReturnToEvaluator()
    {
        // Arrange
        var appId = Guid.NewGuid();
        var savedNoteId = Guid.NewGuid();
        const string savedSoaNote = "<b>Keep this SOA note unchanged</b>";
        var soa = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            ApplicationId = appId,
            Status = SoaStatus.Approved,
            SoaNoteId = savedNoteId,
            Remarks = savedSoaNote
        };
        var op = new OrderOfPayment
        {
            Id = Guid.NewGuid(),
            ApplicationId = appId,
            Status = OpStatus.Billed,
            StatementOfAccount = soa
        };
        var app = new Domain.Entities.Application
        {
            Id = appId,
            Status = ApplicationStatus.PendingPayment
        };

        var command = new ReturnOpCommand(op.Id, "Re-evaluate applicant qualifications", ReturnTarget.Evaluator);

        _repositoryMock
            .Setup(r => r.GetOpByIdAsync(op.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(op);
        _repositoryMock
            .Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(app);

        // Act
        var result = await _handler.Handle(command, CancellationToken.None);

        // Assert
        result.Succeeded.Should().BeTrue();
        op.Status.Should().Be(OpStatus.Returned);
        soa.Status.Should().Be(SoaStatus.Returned);
        soa.Remarks.Should().Be(savedSoaNote);
        soa.SoaNoteId.Should().Be(savedNoteId);
        app.Status.Should().Be(ApplicationStatus.ReturnedForEvaluation);

        _repositoryMock.Verify(r => r.AddSoaHistoryAsync(It.Is<SoaHistory>(h => h.ToStatus == SoaStatus.Returned), It.IsAny<CancellationToken>()), Times.Once);
        _repositoryMock.Verify(r => r.AddApplicationHistoryAsync(It.Is<ApplicationHistory>(h => h.ToStatus == ApplicationStatus.ReturnedForEvaluation), It.IsAny<CancellationToken>()), Times.Once);
        _unitOfWorkMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldSetOpAndSoaStatusReturned_WhenReturnToSupervisor()
    {
        // Arrange
        var soa = new StatementOfAccount { Id = Guid.NewGuid(), Status = SoaStatus.Approved };
        var op = new OrderOfPayment
        {
            Id = Guid.NewGuid(),
            Status = OpStatus.Billed,
            StatementOfAccount = soa
        };

        var command = new ReturnOpCommand(op.Id, "Client failed to pay OP on time; endorsement to supervisor", ReturnTarget.Supervisor);

        _repositoryMock
            .Setup(r => r.GetOpByIdAsync(op.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(op);

        // Act
        var result = await _handler.Handle(command, CancellationToken.None);

        // Assert
        result.Succeeded.Should().BeTrue();
        op.Status.Should().Be(OpStatus.Returned);
        soa.Status.Should().Be(SoaStatus.Returned);

        _repositoryMock.Verify(r => r.AddSoaHistoryAsync(It.Is<SoaHistory>(h => h.ToStatus == SoaStatus.Returned), It.IsAny<CancellationToken>()), Times.Once);
        _unitOfWorkMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }
}
