using System;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.Extensions.Logging;
using Moq;
using Xunit;
using EDGE.Application.Applications.Commands.FinalizeApplicationSubmission;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.UnitTests.Applications;

public class FinalizeAssessmentPolicyTests
{
    [Fact]
    public async Task Handle_ShouldRejectAssessmentOnlySubmission_WhenRegionDisabledAssessmentApplications()
    {
        var tenantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var app = new Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            Status = ApplicationStatus.Draft,
            Intent = ApplicationIntent.AssessmentOnly
        };

        var appRepoMock = new Mock<IApplicationFullRepository>();
        appRepoMock
            .Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(app);

        var authMock = new Mock<IUserAuthorizationService>();
        authMock
            .Setup(a => a.CanSubmitApplicationAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        var regionalConfigMock = new Mock<IRegionalConfigurationService>();
        regionalConfigMock
            .Setup(r => r.GetConfigurationAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new RegionalConfigurationDto
            {
                TenantId = tenantId,
                TenantName = "Region VII",
                AllowAssessmentApplications = false
            });

        var handler = new FinalizeApplicationSubmissionCommandHandler(
            appRepoMock.Object,
            Mock.Of<IRequirementRepository>(),
            Mock.Of<IUserRepository>(),
            Mock.Of<ICurrentUserService>(),
            Mock.Of<ITenantContextService>(),
            Mock.Of<IUnitOfWork>(),
            authMock.Object,
            Mock.Of<ILogger<FinalizeApplicationSubmissionCommandHandler>>(),
            regionalConfigurationService: regionalConfigMock.Object);

        var result = await handler.Handle(new FinalizeApplicationSubmissionCommand(appId), CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.Message.Should().Contain("does not offer Applications for Assessment");
    }
}
