using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Moq;
using Xunit;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Feedback.Commands.SubmitFeedback;
using EDGE.Application.Feedback.Queries.GetApplicationFeedbackStatus;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;

namespace EDGE.Application.UnitTests.Feedback;

public class PreReleaseFeedbackTests
{
    [Fact]
    public void Validator_ShouldAllowPreReleaseCsmWithOptionalMessageAndValidJson()
    {
        var validator = new SubmitFeedbackCommandValidator();
        var cmd = new SubmitFeedbackCommand(
            SenderName: "Juan Dela Cruz",
            SenderEmail: "juan@example.com",
            Subject: "NTC CSM Pre-Release Feedback - Amateur License",
            Message: "",
            Rating: 5,
            IsAnonymous: false,
            TenantId: Guid.NewGuid(),
            ApplicationId: Guid.NewGuid(),
            FeedbackContext: "PreRelease",
            ReferenceNumber: "APP-2026-0001",
            ServiceName: "Amateur Radio Operator Certificate",
            SurveyRatingsJson: "{\"clientType\":\"Citizen\",\"cc1\":1,\"cc2\":1,\"cc3\":1,\"sqd0\":5}");

        var result = validator.Validate(cmd);

        result.IsValid.Should().BeTrue();
    }

    [Fact]
    public void Validator_ShouldRejectPreReleaseWithoutApplicationId_AndInvalidSurveyJson()
    {
        var validator = new SubmitFeedbackCommandValidator();
        var cmd = new SubmitFeedbackCommand(
            SenderName: "Juan Dela Cruz",
            SenderEmail: "juan@example.com",
            Subject: "NTC CSM Pre-Release Feedback",
            Message: "",
            Rating: 5,
            IsAnonymous: false,
            TenantId: null,
            ApplicationId: null,
            FeedbackContext: "PreRelease",
            SurveyRatingsJson: "{not-valid-json");

        var result = validator.Validate(cmd);

        result.IsValid.Should().BeFalse();
        result.Errors.Should().Contain(e => e.PropertyName == nameof(SubmitFeedbackCommand.ApplicationId));
        result.Errors.Should().Contain(e => e.PropertyName == nameof(SubmitFeedbackCommand.SurveyRatingsJson));
    }

    [Fact]
    public async Task SubmitHandler_ShouldInheritTenantAndReferenceFromApplication_AndBeIdempotent()
    {
        var appId = Guid.NewGuid();
        var tenantId = Guid.NewGuid();
        var tenant = new Tenant { Id = tenantId, Code = "NTC-R7", Name = "NTC Region VII" };
        var app = new EDGE.Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            ReferenceNumber = "NTC-R7-2026-0099",
            FormSubmissions = new List<FormSubmission>
            {
                new FormSubmission
                {
                    Form = new Form
                    {
                        Service = new Service { Name = "Radio Station License" }
                    }
                }
            }
        };

        EDGE.Domain.Entities.Feedback? saved = null;

        var feedbackRepo = new Mock<IFeedbackRepository>();
        feedbackRepo
            .Setup(r => r.GetByApplicationIdAsync(appId, "PreRelease", It.IsAny<CancellationToken>()))
            .ReturnsAsync(() => saved);
        feedbackRepo
            .Setup(r => r.AddAsync(It.IsAny<EDGE.Domain.Entities.Feedback>(), It.IsAny<CancellationToken>()))
            .Callback<EDGE.Domain.Entities.Feedback, CancellationToken>((f, _) =>
            {
                if (f.Id == Guid.Empty) f.Id = Guid.NewGuid();
                saved = f;
            })
            .Returns(Task.CompletedTask);

        var tenantRepo = new Mock<ITenantRepository>();
        tenantRepo.Setup(r => r.GetByIdAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(tenant);

        var tenantContext = new Mock<ITenantContextService>();
        var appRepo = new Mock<IApplicationFullRepository>();
        appRepo.Setup(r => r.GetByIdWithDetailsAsync(appId, false, It.IsAny<CancellationToken>())).ReturnsAsync(app);

        var uow = new Mock<IUnitOfWork>();
        uow.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>())).ReturnsAsync(1);

        var handler = new SubmitFeedbackCommandHandler(
            feedbackRepo.Object,
            tenantRepo.Object,
            tenantContext.Object,
            appRepo.Object,
            uow.Object);

        var cmd = new SubmitFeedbackCommand(
            SenderName: "Maria Santos",
            SenderEmail: "maria@example.com",
            Subject: "NTC CSM Pre-Release Feedback",
            Message: "",
            Rating: 5,
            IsAnonymous: false,
            TenantId: null,
            ApplicationId: appId,
            FeedbackContext: "PreRelease",
            SurveyRatingsJson: "{\"clientType\":\"Citizen\",\"cc1\":1,\"cc2\":1,\"cc3\":1,\"sqd0\":5}");

        var first = await handler.Handle(cmd, CancellationToken.None);
        var second = await handler.Handle(cmd, CancellationToken.None);

        first.TenantId.Should().Be(tenantId);
        first.ApplicationId.Should().Be(appId);
        first.FeedbackContext.Should().Be("PreRelease");
        first.ReferenceNumber.Should().Be("NTC-R7-2026-0099");
        first.ServiceName.Should().Be("Radio Station License");
        first.Message.Should().Contain("Overall Satisfaction: 5/5");

        second.Id.Should().Be(first.Id);
        feedbackRepo.Verify(r => r.AddAsync(It.IsAny<EDGE.Domain.Entities.Feedback>(), It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task StatusQueryHandler_ShouldReportTenantPolicyAndFeedbackCompletion()
    {
        var appId = Guid.NewGuid();
        var tenantId = Guid.NewGuid();
        var app = new EDGE.Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            ReferenceNumber = "NTC-NCR-2026-0123",
            FormSubmissions = new List<FormSubmission>
            {
                new FormSubmission
                {
                    Form = new Form
                    {
                        Service = new Service { Name = "Radio Operator Examination" }
                    }
                }
            }
        };

        var appRepo = new Mock<IApplicationFullRepository>();
        appRepo.Setup(r => r.GetByIdWithDetailsAsync(appId, false, It.IsAny<CancellationToken>())).ReturnsAsync(app);

        var feedbackRepo = new Mock<IFeedbackRepository>();
        feedbackRepo
            .Setup(r => r.GetByApplicationIdAsync(appId, "PreRelease", It.IsAny<CancellationToken>()))
            .ReturnsAsync((EDGE.Domain.Entities.Feedback?)null);
        feedbackRepo
            .Setup(r => r.GetByApplicationIdAsync(appId, null, It.IsAny<CancellationToken>()))
            .ReturnsAsync((EDGE.Domain.Entities.Feedback?)null);

        var configService = new Mock<IRegionalConfigurationService>();
        configService
            .Setup(c => c.GetConfigurationAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new RegionalConfigurationDto
            {
                TenantId = tenantId,
                RequireFeedbackBeforeRelease = true
            });

        var handler = new GetApplicationFeedbackStatusQueryHandler(
            appRepo.Object,
            feedbackRepo.Object,
            configService.Object);

        var pending = await handler.Handle(new GetApplicationFeedbackStatusQuery(appId), CancellationToken.None);

        pending.Should().NotBeNull();
        pending!.RequireFeedbackBeforeRelease.Should().BeTrue();
        pending.HasSubmittedFeedback.Should().BeFalse();

        var submittedFeedback = new EDGE.Domain.Entities.Feedback
        {
            Id = Guid.NewGuid(),
            ApplicationId = appId,
            FeedbackContext = "PreRelease",
            Rating = 4,
            CreatedAt = DateTime.UtcNow
        };
        feedbackRepo
            .Setup(r => r.GetByApplicationIdAsync(appId, "PreRelease", It.IsAny<CancellationToken>()))
            .ReturnsAsync(submittedFeedback);

        var completed = await handler.Handle(new GetApplicationFeedbackStatusQuery(appId), CancellationToken.None);

        completed.Should().NotBeNull();
        completed!.HasSubmittedFeedback.Should().BeTrue();
        completed.FeedbackId.Should().Be(submittedFeedback.Id);
        completed.Rating.Should().Be(4);
    }
}
