using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Moq;
using Xunit;
using EDGE.Application.Applications.Commands.CreateSoa;
using EDGE.Application.Applications.Commands.UpdateSoaNumber;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Fees.Calculations;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.UnitTests.Applications;

public class AssessmentOnlySoaNumberTests
{
    private static EDGE.Domain.Entities.Application BuildEvaluatingApplication(ApplicationIntent intent)
    {
        var tenantId = Guid.NewGuid();
        var applicantId = Guid.NewGuid();
        var serviceId = Guid.NewGuid();

        var applicant = new Applicant
        {
            Id = applicantId,
            TenantId = tenantId,
            ApplicantType = ApplicantType.Individual,
            ServiceId = serviceId,
            Service = new Service
            {
                Id = serviceId,
                Name = "Amateur Radio Station License",
                Code = "ARSL"
            },
            ApplicantDetail = new ApplicantDetail
            {
                Id = Guid.NewGuid(),
                FirstName = "Juan",
                LastName = "Dela Cruz"
            }
        };

        var app = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            Status = ApplicationStatus.Evaluating,
            Intent = intent,
            SubmissionMode = SubmissionMode.Single,
            ReferenceNumber = "REF-TEST0001",
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new()
                {
                    ApplicantId = applicantId,
                    Applicant = applicant,
                    SequenceOrder = 1
                }
            }
        };

        return app;
    }

    [Fact]
    public async Task CreateSoa_ForAssessmentOnly_DoesNotAssignOrGenerateSoaNumber()
    {
        var app = BuildEvaluatingApplication(ApplicationIntent.AssessmentOnly);

        var repoMock = new Mock<IApplicationFullRepository>();
        var uowMock = new Mock<IUnitOfWork>();
        var currentUserMock = new Mock<ICurrentUserService>();
        var userRepoMock = new Mock<IUserRepository>();
        var calcEngineMock = new Mock<IFeeCalculationEngine>();
        var numberingMock = new Mock<INumberingSeriesService>();
        var regionalConfigMock = new Mock<IRegionalConfigurationService>();

        StatementOfAccount? capturedSoa = null;
        repoMock
            .Setup(r => r.GetByIdWithDetailsAsync(app.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(app);
        repoMock
            .Setup(r => r.AddSoaAsync(It.IsAny<StatementOfAccount>(), It.IsAny<CancellationToken>()))
            .Callback<StatementOfAccount, CancellationToken>((soa, _) => capturedSoa = soa)
            .Returns(Task.CompletedTask);
        userRepoMock
            .Setup(r => r.GetStaffUserContextAsync(It.IsAny<string?>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(null, "Evaluator One", "Evaluator"));
        regionalConfigMock
            .Setup(r => r.GetConfigurationAsync(app.TenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new RegionalConfigurationDto
            {
                TenantId = app.TenantId,
                AllowManualSoaNumber = true
            });

        var handler = new CreateSoaCommandHandler(
            repository: repoMock.Object,
            unitOfWork: uowMock.Object,
            currentUserService: currentUserMock.Object,
            userRepository: userRepoMock.Object,
            calculationEngine: calcEngineMock.Object,
            numberingSeriesService: numberingMock.Object,
            regionalConfigService: regionalConfigMock.Object);

        var command = new CreateSoaCommand(
            ApplicationId: app.Id,
            ApplicantId: null,
            IssuedToType: "Individual",
            IssuedToName: "Juan Dela Cruz",
            IssuedToAddress: "Cagayan de Oro City",
            DueDate: DateTime.UtcNow.AddDays(30),
            LineItems: new List<CreateSoaLineItemRequest>
            {
                new("Filing Fee", "FF", "Filing fee", null, null, 0, 1, 180m, 180m)
            },
            Remarks: "Preliminary assessment",
            SoaNumber: "61-2026-12-0099");

        var result = await handler.Handle(command, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        capturedSoa.Should().NotBeNull();
        capturedSoa!.SoaNumber.Should().BeEmpty();
        numberingMock.Verify(
            n => n.GenerateSoaNumberAsync(It.IsAny<Guid>(), It.IsAny<CancellationToken>()),
            Times.Never);
    }

    [Fact]
    public async Task CreateSoa_ForRegularApplication_StillGeneratesOfficialSoaNumber()
    {
        var app = BuildEvaluatingApplication(ApplicationIntent.Regular);

        var repoMock = new Mock<IApplicationFullRepository>();
        var uowMock = new Mock<IUnitOfWork>();
        var currentUserMock = new Mock<ICurrentUserService>();
        var userRepoMock = new Mock<IUserRepository>();
        var calcEngineMock = new Mock<IFeeCalculationEngine>();
        var numberingMock = new Mock<INumberingSeriesService>();

        StatementOfAccount? capturedSoa = null;
        repoMock
            .Setup(r => r.GetByIdWithDetailsAsync(app.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(app);
        repoMock
            .Setup(r => r.AddSoaAsync(It.IsAny<StatementOfAccount>(), It.IsAny<CancellationToken>()))
            .Callback<StatementOfAccount, CancellationToken>((soa, _) => capturedSoa = soa)
            .Returns(Task.CompletedTask);
        userRepoMock
            .Setup(r => r.GetStaffUserContextAsync(It.IsAny<string?>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(null, "Evaluator One", "Evaluator"));
        numberingMock
            .Setup(n => n.GenerateSoaNumberAsync(app.TenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync("61-2026-12-0001");

        var handler = new CreateSoaCommandHandler(
            repository: repoMock.Object,
            unitOfWork: uowMock.Object,
            currentUserService: currentUserMock.Object,
            userRepository: userRepoMock.Object,
            calculationEngine: calcEngineMock.Object,
            numberingSeriesService: numberingMock.Object);

        var command = new CreateSoaCommand(
            ApplicationId: app.Id,
            ApplicantId: null,
            IssuedToType: "Individual",
            IssuedToName: "Juan Dela Cruz",
            IssuedToAddress: "Cagayan de Oro City",
            DueDate: DateTime.UtcNow.AddDays(30),
            LineItems: new List<CreateSoaLineItemRequest>
            {
                new("Filing Fee", "FF", "Filing fee", null, null, 0, 1, 180m, 180m)
            },
            Remarks: "Official billing");

        var result = await handler.Handle(command, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        capturedSoa.Should().NotBeNull();
        capturedSoa!.SoaNumber.Should().Be("61-2026-12-0001");
        numberingMock.Verify(
            n => n.GenerateSoaNumberAsync(app.TenantId, It.IsAny<CancellationToken>()),
            Times.Once);
    }

    [Fact]
    public async Task UpdateSoaNumber_ForAssessmentOnlyApplication_ShouldFail()
    {
        var app = BuildEvaluatingApplication(ApplicationIntent.AssessmentOnly);
        var soa = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            Application = app,
            SoaNumber = string.Empty
        };

        var repoMock = new Mock<IApplicationFullRepository>();
        var regionalConfigMock = new Mock<IRegionalConfigurationService>();
        var currentUserMock = new Mock<ICurrentUserService>();
        var userRepoMock = new Mock<IUserRepository>();
        var uowMock = new Mock<IUnitOfWork>();

        repoMock
            .Setup(r => r.GetSoaByIdAsync(soa.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(soa);

        var handler = new UpdateSoaNumberCommandHandler(
            repoMock.Object,
            regionalConfigMock.Object,
            currentUserMock.Object,
            userRepoMock.Object,
            uowMock.Object);

        var result = await handler.Handle(
            new UpdateSoaNumberCommand(soa.Id, "61-2026-12-0055"),
            CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.Message.Should().Contain("Assessment-Only");
        soa.SoaNumber.Should().BeEmpty();
    }
}
