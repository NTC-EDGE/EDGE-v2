using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Moq;
using Xunit;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Feedback.Commands.SubmitFeedback;
using EDGE.Application.Feedback.Queries.GetApplicationFeedbackStatus;
using EDGE.Application.Receipts.Commands.Receipts.IssueOfficialReceipt;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Options;
using EDGE.Infrastructure.Services;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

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

    [Fact]
    public void IssuedDocumentReleaseGate_ShouldBlockNonStaffDuringForIssuance_EnforceCsmWhenIssued_AndAllowStaffDraftPreview()
    {
        // 1. Non-staff client cannot prematurely download while still ForIssuance even if feedback was already submitted
        var prematureClient = IssuedDocumentReleaseGateHelper.EvaluateAccess(
            status: ApplicationStatus.ForIssuance,
            hasExistingIssuedDocs: false,
            isInternalStaff: false,
            requireFeedbackBeforeRelease: true,
            hasSubmittedFeedback: true);
        prematureClient.Decision.Should().Be(IssuedDocumentReleaseDecision.DocumentNotYetIssuedForClient);
        prematureClient.ErrorCode.Should().Be(IssuedDocumentReleaseGateHelper.DocumentNotYetIssuedCode);

        // 2. Internal staff CAN preview draft during ForIssuance
        var staffDraft = IssuedDocumentReleaseGateHelper.EvaluateAccess(
            status: ApplicationStatus.ForIssuance,
            hasExistingIssuedDocs: false,
            isInternalStaff: true,
            requireFeedbackBeforeRelease: true,
            hasSubmittedFeedback: false);
        staffDraft.Decision.Should().Be(IssuedDocumentReleaseDecision.Allowed);

        // 3. Once issued (Completed), non-staff client without CSM is blocked with FEEDBACK_REQUIRED
        var lockedClient = IssuedDocumentReleaseGateHelper.EvaluateAccess(
            status: ApplicationStatus.Completed,
            hasExistingIssuedDocs: true,
            isInternalStaff: false,
            requireFeedbackBeforeRelease: true,
            hasSubmittedFeedback: false);
        lockedClient.Decision.Should().Be(IssuedDocumentReleaseDecision.FeedbackRequired);
        lockedClient.ErrorCode.Should().Be(IssuedDocumentReleaseGateHelper.FeedbackRequiredCode);

        // 4. Once CSM is submitted, non-staff client is allowed
        var unlockedClient = IssuedDocumentReleaseGateHelper.EvaluateAccess(
            status: ApplicationStatus.Completed,
            hasExistingIssuedDocs: true,
            isInternalStaff: false,
            requireFeedbackBeforeRelease: true,
            hasSubmittedFeedback: true);
        unlockedClient.Decision.Should().Be(IssuedDocumentReleaseDecision.Allowed);

        // 5. If tenant disables RequireFeedbackBeforeRelease, non-staff client is allowed without CSM
        var optionalCsmClient = IssuedDocumentReleaseGateHelper.EvaluateAccess(
            status: ApplicationStatus.Completed,
            hasExistingIssuedDocs: true,
            isInternalStaff: false,
            requireFeedbackBeforeRelease: false,
            hasSubmittedFeedback: false);
        optionalCsmClient.Decision.Should().Be(IssuedDocumentReleaseDecision.Allowed);
    }

    [Fact]
    public async Task IssueOfficialReceipt_ShouldTriggerPaymentConfirmedNotification_WhenTransitioningToForIssuance()
    {
        var tenantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var opId = Guid.NewGuid();
        var cashierUserId = Guid.NewGuid();

        var op = new OrderOfPayment
        {
            Id = opId,
            ApplicationId = appId,
            OpNumber = "OP-2026-0001",
            AmountDue = 500m,
            Status = OpStatus.Billed
        };

        var app = new EDGE.Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            ApplicationNumber = "APP-2026-0001",
            ReferenceNumber = "REF-2026-0001",
            Status = ApplicationStatus.PendingPayment,
            OrdersOfPayment = new List<OrderOfPayment> { op }
        };
        op.Application = app;

        var receiptRepo = new Mock<IOfficialReceiptRepository>();
        receiptRepo.Setup(r => r.ExistsOrNumberAsync(tenantId, "OR-2026-1001", null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        receiptRepo.Setup(r => r.GetByOrderOfPaymentIdAsync(opId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<OfficialReceipt>());
        receiptRepo.Setup(r => r.AddAsync(It.IsAny<OfficialReceipt>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);

        var bookletRepo = new Mock<IOrBookletRepository>();

        var appRepo = new Mock<IApplicationFullRepository>();
        appRepo.Setup(r => r.UserExistsAsync(cashierUserId, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        appRepo.Setup(r => r.GetOpByIdAsync(opId, It.IsAny<CancellationToken>())).ReturnsAsync(op);
        appRepo.Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        appRepo.Setup(r => r.UpdateAsync(It.IsAny<EDGE.Domain.Entities.Application>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        appRepo.Setup(r => r.AddOpHistoryAsync(It.IsAny<OpHistory>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        appRepo.Setup(r => r.AddApplicationHistoryAsync(It.IsAny<ApplicationHistory>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        appRepo.Setup(r => r.AddApplicationStatusHistoryAsync(It.IsAny<ApplicationStatusHistory>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);

        var userRepo = new Mock<IUserRepository>();
        userRepo.Setup(u => u.GetStaffUserContextAsync(It.IsAny<string?>(), "Cashier", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(cashierUserId, "Cashier Officer", "Cashier"));

        var currentUser = new Mock<ICurrentUserService>();
        currentUser.SetupGet(c => c.UserId).Returns("clerk-cashier-1");

        var uow = new Mock<IUnitOfWork>();
        uow.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>())).ReturnsAsync(1);

        var emailService = new Mock<IApplicationEmailNotificationService>();
        emailService.Setup(e => e.SendPaymentConfirmedForIssuanceAsync(appId, "OR-2026-1001", 500m, It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);

        var handler = new IssueOfficialReceiptCommandHandler(
            receiptRepo.Object,
            bookletRepo.Object,
            appRepo.Object,
            userRepo.Object,
            currentUser.Object,
            uow.Object,
            Mock.Of<ILogger<IssueOfficialReceiptCommandHandler>>(),
            emailService.Object);

        var result = await handler.Handle(new IssueOfficialReceiptCommand(
            TenantId: tenantId,
            OrderOfPaymentId: opId,
            ManualOrNumber: "OR-2026-1001",
            PayorName: "Juan Dela Cruz",
            Amount: 500m,
            PaymentMethod: PaymentMethod.Cash), CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        app.Status.Should().Be(ApplicationStatus.ForIssuance);
        emailService.Verify(
            e => e.SendPaymentConfirmedForIssuanceAsync(appId, "OR-2026-1001", 500m, It.IsAny<CancellationToken>()),
            Times.Once);
    }

    [Fact]
    public async Task EmailNotificationService_ShouldIncludeArtaCsmGuidance_WhenFeedbackPending_AndOmitWhenSubmitted()
    {
        var tenantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var clientUserId = Guid.NewGuid();

        var app = new EDGE.Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            UserId = clientUserId,
            ReferenceNumber = "NTC-R1-2026-0777",
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new ApplicationApplicant
                {
                    SequenceOrder = 1,
                    Applicant = new Applicant
                    {
                        ApplicantDetail = new ApplicantDetail
                        {
                            FirstName = "Ana",
                            LastName = "Reyes",
                            EmailAddress = "ana.reyes@example.com"
                        }
                    }
                }
            },
            FormSubmissions = new List<FormSubmission>
            {
                new FormSubmission
                {
                    Form = new Form { Service = new Service { Name = "Radio Station License" } }
                }
            }
        };

        var appRepo = new Mock<IApplicationFullRepository>();
        appRepo.Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        appRepo.Setup(r => r.UserExistsAsync(clientUserId, It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var templateRepo = new Mock<INotificationTemplateRepository>();
        templateRepo.Setup(r => r.GetByEventKeyAsync(It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((NotificationTemplate?)null);

        var configService = new Mock<IRegionalConfigurationService>();
        configService.Setup(c => c.GetConfigurationAsync(tenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new RegionalConfigurationDto
            {
                TenantId = tenantId,
                RequireFeedbackBeforeRelease = true
            });

        var sentEmails = new List<string>();
        var emailSender = new Mock<IEmailService>();
        emailSender.Setup(e => e.SendEmailAsync(
                It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .Callback<string, string, string, string, CancellationToken>((_, _, _, html, _) => sentEmails.Add(html))
            .ReturnsAsync(true);

        var userNotifRepo = new Mock<IUserNotificationRepository>();
        var createdNotifs = new List<UserNotification>();
        userNotifRepo.Setup(r => r.CreateNotificationAsync(It.IsAny<UserNotification>(), It.IsAny<CancellationToken>()))
            .Callback<UserNotification, CancellationToken>((n, _) => createdNotifs.Add(n))
            .ReturnsAsync((UserNotification n, CancellationToken _) => n);

        EDGE.Domain.Entities.Feedback? currentFeedback = null;
        var feedbackRepo = new Mock<IFeedbackRepository>();
        feedbackRepo.Setup(r => r.GetByApplicationIdAsync(appId, It.IsAny<string?>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(() => currentFeedback);

        var service = new ApplicationEmailNotificationService(
            appRepo.Object,
            templateRepo.Object,
            configService.Object,
            Mock.Of<ITenantMemberRepository>(),
            Mock.Of<IUserRepository>(),
            userNotifRepo.Object,
            emailSender.Object,
            Options.Create(new EmailOptions()),
            Mock.Of<ILogger<ApplicationEmailNotificationService>>(),
            hubContext: null,
            systemConfigRepository: null,
            feedbackRepository: feedbackRepo.Object);

        // Pending CSM: both Payment Confirmed and Completed notifications mention ARTA CSM survey
        await service.SendPaymentConfirmedForIssuanceAsync(appId, "OR-2026-777", 1500m, CancellationToken.None);
        await service.SendApplicationCompletedAsync(appId, "License #RSL-001", CancellationToken.None);

        sentEmails.Should().HaveCount(2);
        sentEmails[0].Should().Contain("ARTA Client Satisfaction survey");
        sentEmails[1].Should().Contain("ARTA Client Satisfaction survey");
        createdNotifs[0].Body.Should().Contain("ARTA Client Satisfaction survey");
        createdNotifs[1].Body.Should().Contain("ARTA Client Satisfaction survey");

        // Submitted CSM: notifications omit the pending survey prompt
        currentFeedback = new EDGE.Domain.Entities.Feedback { Id = Guid.NewGuid(), ApplicationId = appId, Rating = 5 };
        sentEmails.Clear();
        createdNotifs.Clear();

        await service.SendApplicationCompletedAsync(appId, "License #RSL-001", CancellationToken.None);
        sentEmails.Should().ContainSingle();
        sentEmails[0].Should().NotContain("ARTA Client Satisfaction survey");
        createdNotifs[0].Body.Should().Contain("ready for download");
    }
}
