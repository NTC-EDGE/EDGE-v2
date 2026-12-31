using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.Extensions.Logging;
using Moq;
using Xunit;
using EDGE.Application.Applications.Commands.IssueApplication;
using EDGE.Application.Applications.Commands.SaveIssuanceDraft;
using EDGE.Application.Applications.Commands.TransitionIssuanceApproval;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.UnitTests.Applications;

public class IssuanceApprovalWorkflowTests
{
    private static Domain.Entities.Application CreatePaidForIssuanceApplication(Guid? tenantId = null, Guid? appId = null)
    {
        var tId = tenantId ?? Guid.NewGuid();
        var aId = appId ?? Guid.NewGuid();
        var applicantId = Guid.NewGuid();
        var service = new Service
        {
            Id = Guid.NewGuid(),
            Code = "RSL-101",
            Name = "Radio Station License",
            Group = "Licensing"
        };
        var applicant = new Applicant
        {
            Id = applicantId,
            ServiceId = service.Id,
            Service = service
        };

        return new Domain.Entities.Application
        {
            Id = aId,
            TenantId = tId,
            ReferenceNumber = "NTC-R07-2026-0001",
            Status = ApplicationStatus.ForIssuance,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new()
                {
                    ApplicationId = aId,
                    ApplicantId = applicantId,
                    Applicant = applicant,
                    SequenceOrder = 1
                }
            },
            OrdersOfPayment = new List<OrderOfPayment>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    ApplicationId = aId,
                    Status = OpStatus.Paid,
                    OfficialReceiptNumber = "OR-2026-8881"
                }
            },
            IssuedDocumentDetails = new List<IssuedDocumentDetail>(),
            Histories = new List<ApplicationHistory>()
        };
    }

    [Fact]
    public void ReleaseGate_ShouldBlockNonStaffClient_DuringForIssuance_EvenWhenDraftIssuedDocExists()
    {
        var clientResult = IssuedDocumentReleaseGateHelper.EvaluateAccess(
            status: ApplicationStatus.ForIssuance,
            hasExistingIssuedDocs: true,
            isInternalStaff: false,
            requireFeedbackBeforeRelease: false,
            hasSubmittedFeedback: true);

        clientResult.Decision.Should().Be(IssuedDocumentReleaseDecision.DocumentNotYetIssuedForClient);
        clientResult.ErrorCode.Should().Be(IssuedDocumentReleaseGateHelper.DocumentNotYetIssuedCode);

        var staffResult = IssuedDocumentReleaseGateHelper.EvaluateAccess(
            status: ApplicationStatus.ForIssuance,
            hasExistingIssuedDocs: true,
            isInternalStaff: true,
            requireFeedbackBeforeRelease: true,
            hasSubmittedFeedback: false);

        staffResult.Decision.Should().Be(IssuedDocumentReleaseDecision.Allowed);
    }

    [Fact]
    public async Task SaveIssuanceDraft_ShouldSaveDraftAndOptionallyEndorseToChief_WithoutCompletingApplication()
    {
        var app = CreatePaidForIssuanceApplication();
        var evaluatorId = Guid.NewGuid();
        var repo = new Mock<IApplicationFullRepository>();
        var uow = new Mock<IUnitOfWork>();
        var currentUser = new Mock<ICurrentUserService>();
        var userRepo = new Mock<IUserRepository>();
        var auth = new Mock<IUserAuthorizationService>();
        var dispatcher = new Mock<IInAppNotificationDispatcher>();
        var logger = new Mock<ILogger<SaveIssuanceDraftCommandHandler>>();

        currentUser.Setup(x => x.UserId).Returns(evaluatorId.ToString());
        auth.Setup(x => x.HasAnyPermissionAsync(It.IsAny<IEnumerable<string>>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        userRepo.Setup(x => x.GetStaffUserContextAsync(It.IsAny<string?>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(evaluatorId, "Engr. Maria Santos", "Evaluator"));
        repo.Setup(x => x.GetByIdWithDetailsAsync(app.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(app);
        repo.Setup(x => x.AddIssuedDocumentDetailAsync(It.IsAny<IssuedDocumentDetail>(), It.IsAny<CancellationToken>()))
            .Callback<IssuedDocumentDetail, CancellationToken>((doc, _) => app.IssuedDocumentDetails.Add(doc))
            .Returns(Task.CompletedTask);
        repo.Setup(x => x.AddApplicationHistoryAsync(It.IsAny<ApplicationHistory>(), It.IsAny<CancellationToken>()))
            .Callback<ApplicationHistory, CancellationToken>((h, _) => app.Histories.Add(h))
            .Returns(Task.CompletedTask);

        var handler = new SaveIssuanceDraftCommandHandler(
            repo.Object,
            uow.Object,
            currentUser.Object,
            userRepo.Object,
            auth.Object,
            logger.Object,
            dispatcher.Object);

        // 1. Save draft only
        var saveRes = await handler.Handle(new SaveIssuanceDraftCommand
        {
            ApplicationId = app.Id,
            DocumentType = "License",
            FormNumber = "NTC-R07-2026-FORM-0101",
            LicenseNumber = "RSL-2026-0101",
            IssueDate = DateTime.UtcNow,
            EndorseToChief = false
        }, CancellationToken.None);

        saveRes.Succeeded.Should().BeTrue();
        app.Status.Should().Be(ApplicationStatus.ForIssuance);
        app.IssuedDocumentDetails.Should().HaveCount(1);
        app.IssuedDocumentDetails.First().ApprovalStage.Should().Be(IssuanceApprovalStage.Draft);

        // 2. Update same draft in-place and endorse to Chief
        var endorseRes = await handler.Handle(new SaveIssuanceDraftCommand
        {
            ApplicationId = app.Id,
            DocumentType = "License",
            FormNumber = "NTC-R07-2026-FORM-0102",
            LicenseNumber = "RSL-2026-0102",
            IssueDate = DateTime.UtcNow,
            EndorseToChief = true,
            EndorsementRemarks = "Ready for Chief review."
        }, CancellationToken.None);

        endorseRes.Succeeded.Should().BeTrue();
        app.Status.Should().Be(ApplicationStatus.ForIssuance);
        app.IssuedDocumentDetails.Should().HaveCount(1);
        app.IssuedDocumentDetails.First().FormNumber.Should().Be("NTC-R07-2026-FORM-0102");
        app.IssuedDocumentDetails.First().ApprovalStage.Should().Be(IssuanceApprovalStage.PendingChiefApproval);

        dispatcher.Verify(
            d => d.DispatchToTenantRolesAsync(
                app.TenantId,
                It.Is<IEnumerable<string>>(roles => roles.Contains("chief_eod")),
                NotificationType.ApplicationEndorsed,
                It.IsAny<string>(),
                It.IsAny<string>(),
                It.IsAny<string>(),
                It.IsAny<string>(),
                NotificationSoundEvents.EndorsedApplication,
                null,
                evaluatorId,
                It.IsAny<CancellationToken>()),
            Times.Once);
    }

    [Fact]
    public async Task TransitionIssuanceApproval_ShouldAdvanceChiefToRdToEvaluator_AndKeepForIssuanceOnReturn()
    {
        var app = CreatePaidForIssuanceApplication();
        var evaluatorId = Guid.NewGuid();
        var chiefId = Guid.NewGuid();
        var rdId = Guid.NewGuid();

        app.IssuedDocumentDetails.Add(new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            DocumentType = "License",
            FormNumber = "FORM-1001",
            LicenseNumber = "LIC-1001",
            ApprovalStage = IssuanceApprovalStage.PendingChiefApproval,
            PreparedByUserId = evaluatorId,
            PreparedByStaffName = "Engr. Maria Santos",
            OriginalEvaluatorUserId = evaluatorId,
            OriginalEvaluatorName = "Engr. Maria Santos",
            IssuedByStaffName = "Engr. Maria Santos"
        });

        var repo = new Mock<IApplicationFullRepository>();
        var uow = new Mock<IUnitOfWork>();
        var currentUser = new Mock<ICurrentUserService>();
        var userRepo = new Mock<IUserRepository>();
        var auth = new Mock<IUserAuthorizationService>();
        var dispatcher = new Mock<IInAppNotificationDispatcher>();
        var logger = new Mock<ILogger<TransitionIssuanceApprovalCommandHandler>>();

        repo.Setup(x => x.GetByIdWithDetailsAsync(app.Id, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        repo.Setup(x => x.AddApplicationHistoryAsync(It.IsAny<ApplicationHistory>(), It.IsAny<CancellationToken>()))
            .Callback<ApplicationHistory, CancellationToken>((h, _) => app.Histories.Add(h))
            .Returns(Task.CompletedTask);
        auth.Setup(x => x.HasAnyPermissionAsync(It.IsAny<IEnumerable<string>>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        auth.Setup(x => x.HasPermissionAsync(It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        var handler = new TransitionIssuanceApprovalCommandHandler(
            repo.Object,
            uow.Object,
            currentUser.Object,
            userRepo.Object,
            auth.Object,
            logger.Object,
            dispatcher.Object);

        // 1. Plain evaluator cannot endorse to RD
        currentUser.Setup(x => x.UserId).Returns(evaluatorId.ToString());
        userRepo.Setup(x => x.GetStaffUserContextAsync(It.IsAny<string?>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(evaluatorId, "Engr. Maria Santos", "Evaluator"));
        var deniedChief = await handler.Handle(new TransitionIssuanceApprovalCommand
        {
            ApplicationId = app.Id,
            Action = IssuanceTransitionActions.EndorseToRd
        }, CancellationToken.None);
        deniedChief.Succeeded.Should().BeFalse();
        deniedChief.Message.Should().Contain("403");

        // 2. Chief of EOD endorses to Regional Director
        currentUser.Setup(x => x.UserId).Returns(chiefId.ToString());
        userRepo.Setup(x => x.GetStaffUserContextAsync(It.IsAny<string?>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(chiefId, "Engr. Jose Cruz", "Chief of EOD"));
        var toRd = await handler.Handle(new TransitionIssuanceApprovalCommand
        {
            ApplicationId = app.Id,
            Action = IssuanceTransitionActions.EndorseToRd,
            Remarks = "Verified control numbers."
        }, CancellationToken.None);
        toRd.Succeeded.Should().BeTrue();
        app.Status.Should().Be(ApplicationStatus.ForIssuance);
        app.IssuedDocumentDetails.First().ApprovalStage.Should().Be(IssuanceApprovalStage.PendingRdApproval);
        app.IssuedDocumentDetails.First().ChiefApprovedByName.Should().Be("Engr. Jose Cruz");

        // 3. Regional Director returns to Evaluator -> stays ForIssuance, resets to Draft
        currentUser.Setup(x => x.UserId).Returns(rdId.ToString());
        userRepo.Setup(x => x.GetStaffUserContextAsync(It.IsAny<string?>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(rdId, "Dir. Elena Reyes", "Regional Director"));
        var returnedRes = await handler.Handle(new TransitionIssuanceApprovalCommand
        {
            ApplicationId = app.Id,
            Action = IssuanceTransitionActions.ReturnForRevision,
            ReturnTarget = IssuanceReturnTargets.Evaluator,
            Remarks = "Correct license prefix."
        }, CancellationToken.None);
        returnedRes.Succeeded.Should().BeTrue();
        app.Status.Should().Be(ApplicationStatus.ForIssuance);
        app.IssuedDocumentDetails.First().ApprovalStage.Should().Be(IssuanceApprovalStage.Draft);
        app.IssuedDocumentDetails.First().IssuanceReturnRemarks.Should().Be("Correct license prefix.");
        app.IssuedDocumentDetails.First().ChiefApprovedByUserId.Should().BeNull();

        // 4. Advance back to PendingRdApproval and let RD grant ApproveForRelease
        app.IssuedDocumentDetails.First().ApprovalStage = IssuanceApprovalStage.PendingRdApproval;
        var rdApprove = await handler.Handle(new TransitionIssuanceApprovalCommand
        {
            ApplicationId = app.Id,
            Action = IssuanceTransitionActions.ApproveForRelease,
            Remarks = "Approved for printing."
        }, CancellationToken.None);
        rdApprove.Succeeded.Should().BeTrue();
        app.Status.Should().Be(ApplicationStatus.ForIssuance);
        app.IssuedDocumentDetails.First().ApprovalStage.Should().Be(IssuanceApprovalStage.ApprovedForRelease);
        app.IssuedDocumentDetails.First().RdApprovedByName.Should().Be("Dir. Elena Reyes");
        app.IssuedDocumentDetails.First().EndorsedToUserId.Should().Be(evaluatorId);
    }

    [Fact]
    public async Task IssueApplication_ShouldEnforceRegionalApprovalChain_AndUpdateDraftInPlaceOnFinalRelease()
    {
        var app = CreatePaidForIssuanceApplication();
        var evaluatorId = Guid.NewGuid();
        var rdId = Guid.NewGuid();
        var draftId = Guid.NewGuid();

        app.IssuedDocumentDetails.Add(new IssuedDocumentDetail
        {
            Id = draftId,
            ApplicationId = app.Id,
            ApplicantId = app.ApplicationApplicants.First().ApplicantId,
            DocumentType = "License",
            FormNumber = "FORM-2001",
            LicenseNumber = "LIC-2001",
            ApprovalStage = IssuanceApprovalStage.PendingChiefApproval,
            PreparedByUserId = evaluatorId,
            PreparedByStaffName = "Engr. Maria Santos",
            IssuedByStaffName = "Engr. Maria Santos"
        });

        var repo = new Mock<IApplicationFullRepository>();
        var uow = new Mock<IUnitOfWork>();
        var currentUser = new Mock<ICurrentUserService>();
        var userRepo = new Mock<IUserRepository>();
        var auth = new Mock<IUserAuthorizationService>();
        var logger = new Mock<ILogger<IssueApplicationCommandHandler>>();
        var regionalConfigService = new Mock<IRegionalConfigurationService>();

        repo.Setup(x => x.GetByIdWithDetailsAsync(app.Id, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        repo.Setup(x => x.AddApplicationHistoryAsync(It.IsAny<ApplicationHistory>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        auth.Setup(x => x.HasAnyPermissionAsync(It.IsAny<IEnumerable<string>>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        currentUser.Setup(x => x.UserId).Returns(evaluatorId.ToString());
        userRepo.Setup(x => x.GetStaffUserContextAsync(It.IsAny<string?>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(evaluatorId, "Engr. Maria Santos", "Evaluator"));

        regionalConfigService
            .Setup(x => x.GetConfigurationAsync(app.TenantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new RegionalConfigurationDto
            {
                TenantId = app.TenantId,
                RequireIssuanceApprovalChain = true,
                ReturnToEvaluatorAfterRdApproval = true
            });

        var handler = new IssueApplicationCommandHandler(
            repo.Object,
            uow.Object,
            currentUser.Object,
            userRepo.Object,
            auth.Object,
            logger.Object,
            regionalConfigurationService: regionalConfigService.Object);

        // 1. Blocked while still PendingChiefApproval
        var blockedRes = await handler.Handle(new IssueApplicationCommand
        {
            ApplicationId = app.Id,
            DocumentType = "License",
            FormNumber = "FORM-2001",
            LicenseNumber = "LIC-2001",
            IssueDate = DateTime.UtcNow
        }, CancellationToken.None);

        blockedRes.Succeeded.Should().BeFalse();
        blockedRes.Message.Should().Contain("Chief of EOD");
        app.Status.Should().Be(ApplicationStatus.ForIssuance);

        // 2. Allowed once ApprovedForRelease -> updates existing draft row in-place (no duplicates)
        app.IssuedDocumentDetails.First().ApprovalStage = IssuanceApprovalStage.ApprovedForRelease;
        app.IssuedDocumentDetails.First().RdApprovedByUserId = rdId;
        app.IssuedDocumentDetails.First().RdApprovedByName = "Dir. Elena Reyes";

        var releasedRes = await handler.Handle(new IssueApplicationCommand
        {
            ApplicationId = app.Id,
            DocumentType = "License",
            FormNumber = "FORM-2001",
            LicenseNumber = "LIC-2001",
            IssueDate = DateTime.UtcNow
        }, CancellationToken.None);

        releasedRes.Succeeded.Should().BeTrue();
        app.Status.Should().Be(ApplicationStatus.Completed);
        app.IssuedDocumentDetails.Should().HaveCount(1);
        app.IssuedDocumentDetails.First().Id.Should().Be(draftId);
        app.IssuedDocumentDetails.First().ApprovalStage.Should().Be(IssuanceApprovalStage.Released);
        app.IssuedDocumentDetails.First().RdApprovedByName.Should().Be("Dir. Elena Reyes");
        repo.Verify(x => x.AddIssuedDocumentDetailAsync(It.IsAny<IssuedDocumentDetail>(), It.IsAny<CancellationToken>()), Times.Never);
    }
}
