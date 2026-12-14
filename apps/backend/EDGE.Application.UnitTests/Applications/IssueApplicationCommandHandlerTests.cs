using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.Extensions.Logging;
using Moq;
using Xunit;
using EDGE.Application.Applications.Commands.IssueApplication;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.UnitTests.Applications;

public class IssueApplicationCommandHandlerTests
{
    private readonly Mock<IApplicationFullRepository> _repositoryMock = new();
    private readonly Mock<IUnitOfWork> _unitOfWorkMock = new();
    private readonly Mock<ICurrentUserService> _currentUserServiceMock = new();
    private readonly Mock<IUserRepository> _userRepositoryMock = new();
    private readonly Mock<IUserAuthorizationService> _userAuthServiceMock = new();
    private readonly Mock<ILogger<IssueApplicationCommandHandler>> _loggerMock = new();
    private readonly IssueApplicationCommandHandler _handler;

    public IssueApplicationCommandHandlerTests()
    {
        _userAuthServiceMock
            .Setup(a => a.HasAnyPermissionAsync(It.IsAny<IEnumerable<string>>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        _userRepositoryMock
            .Setup(u => u.GetStaffUserContextAsync(It.IsAny<string?>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((string? id, string defaultRole, CancellationToken _) => new StaffUserContext(Guid.NewGuid(), "Engr. Jane Evaluator", defaultRole));

        _handler = new IssueApplicationCommandHandler(
            _repositoryMock.Object,
            _unitOfWorkMock.Object,
            _currentUserServiceMock.Object,
            _userRepositoryMock.Object,
            _userAuthServiceMock.Object,
            _loggerMock.Object);
    }

    [Fact]
    public async Task Handle_ShouldReturnFail_WhenApplicationNotFound()
    {
        // Arrange
        var command = new IssueApplicationCommand
        {
            ApplicationId = Guid.NewGuid(),
            FormNumber = "NTC-R07-2026-FORM-1001",
            IssueDate = DateTime.UtcNow
        };

        _repositoryMock
            .Setup(r => r.GetByIdWithDetailsAsync(command.ApplicationId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((Domain.Entities.Application?)null);

        // Act
        var result = await _handler.Handle(command, CancellationToken.None);

        // Assert
        result.Succeeded.Should().BeFalse();
        result.Message.Should().Be("Application not found.");
    }

    [Fact]
    public async Task Handle_ShouldReturnFail_WhenApplicationNotInForIssuanceStatus()
    {
        // Arrange
        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            Status = ApplicationStatus.Evaluating
        };

        var command = new IssueApplicationCommand
        {
            ApplicationId = app.Id,
            FormNumber = "NTC-R07-2026-FORM-1001",
            IssueDate = DateTime.UtcNow
        };

        _repositoryMock
            .Setup(r => r.GetByIdWithDetailsAsync(app.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(app);

        // Act
        var result = await _handler.Handle(command, CancellationToken.None);

        // Assert
        result.Succeeded.Should().BeFalse();
        result.Message.Should().Contain("Cannot issue document. Application is not in 'ForIssuance' status");
    }

    [Fact]
    public async Task Handle_ShouldReturnFail_WhenPaymentNotVerified()
    {
        // Arrange
        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            Status = ApplicationStatus.ForIssuance,
            OrdersOfPayment = new List<OrderOfPayment>
            {
                new OrderOfPayment
                {
                    Status = OpStatus.Billed, // Not Paid
                    AmountDue = 500m
                }
            }
        };

        var command = new IssueApplicationCommand
        {
            ApplicationId = app.Id,
            FormNumber = "NTC-R07-2026-FORM-1001",
            IssueDate = DateTime.UtcNow
        };

        _repositoryMock
            .Setup(r => r.GetByIdWithDetailsAsync(app.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(app);

        // Act
        var result = await _handler.Handle(command, CancellationToken.None);

        // Assert
        result.Succeeded.Should().BeFalse();
        result.Message.Should().Contain("Payment has not been verified");
    }

    [Fact]
    public async Task Handle_ShouldSuccessfullyIssueDocument_WhenPrimaryEvaluatorIssues()
    {
        // Arrange
        var evaluatorUserId = Guid.NewGuid();
        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            Status = ApplicationStatus.ForIssuance,
            OrdersOfPayment = new List<OrderOfPayment>
            {
                new OrderOfPayment
                {
                    Status = OpStatus.Paid,
                    OfficialReceiptNumber = "OR-12345"
                }
            },
            Histories = new List<ApplicationHistory>
            {
                new ApplicationHistory
                {
                    Action = "Technical Evaluation Approved",
                    PerformedByUserId = evaluatorUserId,
                    StaffName = "Engr. Jane Evaluator",
                    Timestamp = DateTime.UtcNow.AddDays(-1)
                }
            }
        };

        _userRepositoryMock
            .Setup(u => u.GetStaffUserContextAsync(It.IsAny<string?>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(evaluatorUserId, "Engr. Jane Evaluator", "Evaluator"));

        _repositoryMock
            .Setup(r => r.GetByIdWithDetailsAsync(app.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(app);

        var command = new IssueApplicationCommand
        {
            ApplicationId = app.Id,
            DocumentType = "Radio Station License",
            FormNumber = "NTC-R07-2026-FORM-1001",
            LicenseNumber = "NTC-R07-2026-LIC-1001",
            CallSign = "DWXX",
            StationClass = "FX",
            FrequencyBand = "144-146 MHz",
            IssueDate = DateTime.UtcNow,
            ExpiryDate = DateTime.UtcNow.AddYears(3),
            Remarks = "Approved and issued."
        };

        // Act
        var result = await _handler.Handle(command, CancellationToken.None);

        // Assert
        result.Succeeded.Should().BeTrue();
        result.Data.Should().NotBeNull();
        result.Data!.FormNumber.Should().Be("NTC-R07-2026-FORM-1001");
        result.Data.LicenseNumber.Should().Be("NTC-R07-2026-LIC-1001");
        result.Data.IsAlternateIssuer.Should().BeFalse();
        result.Data.OfficialReceiptNumber.Should().Be("OR-12345");

        app.Status.Should().Be(ApplicationStatus.Completed);
        _repositoryMock.Verify(r => r.AddIssuedDocumentDetailAsync(It.Is<IssuedDocumentDetail>(d =>
            d.FormNumber == "NTC-R07-2026-FORM-1001" &&
            d.LicenseNumber == "NTC-R07-2026-LIC-1001" &&
            d.IsAlternateIssuer == false), It.IsAny<CancellationToken>()), Times.Once);

        _unitOfWorkMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldSuccessfullyIssueDocument_WhenAlternateEvaluatorIssuesOnBehalfOfPrimary()
    {
        // Arrange
        var originalEvaluatorUserId = Guid.NewGuid();
        var alternateEvaluatorUserId = Guid.NewGuid();

        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            Status = ApplicationStatus.ForIssuance,
            OrdersOfPayment = new List<OrderOfPayment>
            {
                new OrderOfPayment
                {
                    Status = OpStatus.Paid,
                    OfficialReceiptNumber = "OR-998877"
                }
            },
            Histories = new List<ApplicationHistory>
            {
                new ApplicationHistory
                {
                    Action = "Technical Evaluation Approved",
                    PerformedByUserId = originalEvaluatorUserId,
                    StaffName = "Engr. Primary Evaluator",
                    Timestamp = DateTime.UtcNow.AddDays(-2)
                }
            }
        };

        // Alternate evaluator is calling the API
        _userRepositoryMock
            .Setup(u => u.GetStaffUserContextAsync(It.IsAny<string?>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(alternateEvaluatorUserId, "Engr. Alternate Standin", "Evaluator"));

        _repositoryMock
            .Setup(r => r.GetByIdWithDetailsAsync(app.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(app);

        var command = new IssueApplicationCommand
        {
            ApplicationId = app.Id,
            DocumentType = "Permit to Purchase",
            FormNumber = "NTC-R07-2026-FORM-8888",
            IssueDate = DateTime.UtcNow,
            Remarks = "Issued by standby evaluator due to urgent release."
        };

        // Act
        var result = await _handler.Handle(command, CancellationToken.None);

        // Assert
        result.Succeeded.Should().BeTrue();
        result.Data.Should().NotBeNull();
        result.Data!.IsAlternateIssuer.Should().BeTrue();
        result.Data.OriginalEvaluatorName.Should().Be("Engr. Primary Evaluator");
        result.Data.IssuedByStaffName.Should().Be("Engr. Alternate Standin");

        app.Status.Should().Be(ApplicationStatus.Completed);
        _repositoryMock.Verify(r => r.AddIssuedDocumentDetailAsync(It.Is<IssuedDocumentDetail>(d =>
            d.FormNumber == "NTC-R07-2026-FORM-8888" &&
            d.IsAlternateIssuer == true &&
            d.OriginalEvaluatorName == "Engr. Primary Evaluator"), It.IsAny<CancellationToken>()), Times.Once);

        _repositoryMock.Verify(r => r.AddApplicationHistoryAsync(It.Is<ApplicationHistory>(h =>
            h.ToStatus == ApplicationStatus.Completed &&
            h.Action.Contains("Alternate Issuing Officer")), It.IsAny<CancellationToken>()), Times.Once);

        _unitOfWorkMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task ValidatorAndHandler_ShouldAcceptAndNormalizeLongServiceNameAsDocumentType()
    {
        // Arrange: 87-character seeded FLM Radio Station License service name
        const string longServiceName = "LICENSES FOR GOVERNMENT AND PRIVATE RADIO STATIONS IN THE FIXED AND LAND MOBILE SERVICE";
        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            Status = ApplicationStatus.ForIssuance,
            OrdersOfPayment = new List<OrderOfPayment>
            {
                new OrderOfPayment
                {
                    Status = OpStatus.Paid,
                    OfficialReceiptNumber = "OR-554433"
                }
            }
        };

        _repositoryMock
            .Setup(r => r.GetByIdWithDetailsAsync(app.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(app);

        var command = new IssueApplicationCommand
        {
            ApplicationId = app.Id,
            DocumentType = longServiceName,
            FormNumber = "NTC-R07-2026-FORM-7777",
            LicenseNumber = "NTC-R07-2026-LIC-7777",
            IssueDate = DateTime.UtcNow,
            ExpiryDate = DateTime.UtcNow.AddYears(3)
        };

        // Act
        var validator = new IssueApplicationCommandValidator();
        var validation = await validator.ValidateAsync(command);
        var result = await _handler.Handle(command, CancellationToken.None);

        // Assert
        validation.IsValid.Should().BeTrue();
        result.Succeeded.Should().BeTrue();
        result.Data.Should().NotBeNull();
        result.Data!.DocumentType.Should().Be("License");
        _repositoryMock.Verify(r => r.AddIssuedDocumentDetailAsync(It.Is<IssuedDocumentDetail>(d =>
            d.DocumentType == "License" &&
            d.FormNumber == "NTC-R07-2026-FORM-7777"), It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Handle_ShouldRejectMismatchedDocumentType_WhenLicenseApplicationAttemptsAccreditation()
    {
        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            Status = ApplicationStatus.ForIssuance,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new ApplicationApplicant
                {
                    ApplicantId = Guid.NewGuid(),
                    Applicant = new Applicant
                    {
                        Service = new Service
                        {
                            Code = "NTC_FLM_LICENSES",
                            Name = "LICENSES FOR GOVERNMENT AND PRIVATE RADIO STATIONS IN THE FIXED AND LAND MOBILE SERVICE",
                            ServiceCategory = new ServiceCategory { Name = "Licenses" }
                        }
                    }
                }
            },
            OrdersOfPayment = new List<OrderOfPayment>
            {
                new OrderOfPayment { Status = OpStatus.Paid, OfficialReceiptNumber = "OR-112233" }
            }
        };

        _repositoryMock
            .Setup(r => r.GetByIdWithDetailsAsync(app.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(app);

        var command = new IssueApplicationCommand
        {
            ApplicationId = app.Id,
            DocumentType = "Accreditation",
            FormNumber = "NTC-R07-2026-FORM-9001",
            IssueDate = DateTime.UtcNow
        };

        var result = await _handler.Handle(command, CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.Message.Should().Contain("not valid for this License application");
        _repositoryMock.Verify(
            r => r.AddIssuedDocumentDetailAsync(It.IsAny<IssuedDocumentDetail>(), It.IsAny<CancellationToken>()),
            Times.Never);
    }

    [Fact]
    public async Task Handle_ShouldStripLicenseNumberExpiryAndRadioFields_WhenIssuingExamAdmissionSlip()
    {
        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            Status = ApplicationStatus.ForIssuance,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new ApplicationApplicant
                {
                    ApplicantId = Guid.NewGuid(),
                    Applicant = new Applicant
                    {
                        Service = new Service
                        {
                            Code = "EXAM_RTG",
                            Name = "Commercial Radio Operator Examination",
                            ServiceCategory = new ServiceCategory { Name = "Exams" }
                        }
                    }
                }
            },
            OrdersOfPayment = new List<OrderOfPayment>
            {
                new OrderOfPayment { Status = OpStatus.Paid, OfficialReceiptNumber = "OR-EXAM-100" }
            }
        };

        _repositoryMock
            .Setup(r => r.GetByIdWithDetailsAsync(app.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(app);

        var command = new IssueApplicationCommand
        {
            ApplicationId = app.Id,
            DocumentType = "Admission Slip",
            FormNumber = "NTC-R07-2026-ADM-1001",
            LicenseNumber = "SHOULD-BE-STRIPPED",
            CallSign = "DX7FAKE",
            StationClass = "FX",
            FrequencyBand = "144 MHz",
            IssueDate = DateTime.UtcNow,
            ExpiryDate = DateTime.UtcNow.AddYears(3)
        };

        var result = await _handler.Handle(command, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Data.Should().NotBeNull();
        result.Data!.DocumentType.Should().Be("Admission Slip");
        result.Data.LicenseNumber.Should().BeNull();
        result.Data.ExpiryDate.Should().BeNull();
        result.Data.CallSign.Should().BeNull();
        result.Data.StationClass.Should().BeNull();
        result.Data.FrequencyBand.Should().BeNull();
    }

    [Fact]
    public async Task GenerateNextDocumentNumber_ShouldOmitLicenseNumberAndExpiryForExamAdmissionSlip()
    {
        var app = new Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new ApplicationApplicant
                {
                    Applicant = new Applicant
                    {
                        Service = new Service
                        {
                            Code = "EXAM_RTG",
                            Name = "Commercial Radio Operator Examination",
                            ServiceCategory = new ServiceCategory { Name = "Exams" }
                        }
                    }
                }
            }
        };

        _repositoryMock
            .Setup(r => r.GetByIdWithDetailsAsync(app.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(app);

        var queryHandler = new EDGE.Application.Applications.Queries.GenerateNextDocumentNumber.GenerateNextDocumentNumberQueryHandler(
            _repositoryMock.Object);

        var result = await queryHandler.Handle(
            new EDGE.Application.Applications.Queries.GenerateNextDocumentNumber.GenerateNextDocumentNumberQuery { ApplicationId = app.Id },
            CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Data.Should().NotBeNull();
        result.Data!.CanonicalDocumentType.Should().Be("Admission Slip");
        result.Data.IsExamAdmission.Should().BeTrue();
        result.Data.RequiresSecondaryNumber.Should().BeFalse();
        result.Data.RequiresExpiryDate.Should().BeFalse();
        result.Data.RecommendedLicenseNumber.Should().BeNull();
        result.Data.RecommendedExpiryDate.Should().BeNull();
        result.Data.RecommendedFormNumber.Should().Contain("-ADM-");
    }
}
