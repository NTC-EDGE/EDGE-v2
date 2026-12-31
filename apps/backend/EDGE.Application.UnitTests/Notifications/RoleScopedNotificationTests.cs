using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Applications.Commands.ReturnOp;
using EDGE.Application.Applications.Commands.ReturnSoa;
using EDGE.Application.Applications.Commands.UpdateApplicationStatus;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Conversations.Commands.SendMessage;
using EDGE.Application.Notifications;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using Microsoft.Extensions.Logging;
using Moq;
using Xunit;

namespace EDGE.Application.UnitTests.Notifications;

public class RoleScopedNotificationTests
{
    [Fact]
    public async Task ReturnSoa_NotifiesAssignedEvaluatorOnly_WithReturnedSound()
    {
        var tenantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var soaId = Guid.NewGuid();
        var accountantId = Guid.NewGuid();
        var evaluatorId = Guid.NewGuid();
        var clientId = Guid.NewGuid();

        var app = new EDGE.Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            UserId = clientId,
            ReferenceNumber = "REF-2026-001",
            Status = ApplicationStatus.ForAccountant,
            Histories = new List<ApplicationHistory>
            {
                new ApplicationHistory
                {
                    ApplicationId = appId,
                    PerformedByUserId = evaluatorId,
                    StaffName = "Eval Juan",
                    StaffRole = "Regional Evaluator",
                    Action = "Approved Evaluation",
                    Timestamp = DateTime.UtcNow.AddMinutes(-10)
                }
            }
        };

        var soa = new StatementOfAccount
        {
            Id = soaId,
            ApplicationId = appId,
            Application = app,
            Status = SoaStatus.ForOrderOfPayment
        };

        var repo = new Mock<IApplicationFullRepository>();
        repo.Setup(r => r.GetSoaByIdAsync(soaId, It.IsAny<CancellationToken>())).ReturnsAsync(soa);
        repo.Setup(r => r.UserExistsAsync(accountantId, It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var userRepo = new Mock<IUserRepository>();
        userRepo.Setup(r => r.GetStaffUserContextAsync(It.IsAny<string?>(), "Accountant", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(accountantId, "Acct Maria", "Accountant"));

        var currentUser = new Mock<ICurrentUserService>();
        currentUser.SetupGet(c => c.UserId).Returns(accountantId.ToString());

        var uow = new Mock<IUnitOfWork>();
        var dispatcher = new Mock<IInAppNotificationDispatcher>();

        var handler = new ReturnSoaCommandHandler(
            repo.Object,
            uow.Object,
            currentUser.Object,
            userRepo.Object,
            dispatcher.Object);

        var res = await handler.Handle(new ReturnSoaCommand(soaId, "Incorrect fee code", appId), CancellationToken.None);

        Assert.True(res.Succeeded);
        dispatcher.Verify(d => d.DispatchToUsersAsync(
            It.Is<IEnumerable<Guid>>(ids => ids.SequenceEqual(new[] { evaluatorId })),
            tenantId,
            NotificationType.ApplicationReturned,
            It.Is<string>(t => t.Contains("SOA Returned")),
            It.Is<string>(b => b.Contains("Incorrect fee code")),
            It.IsAny<string?>(),
            It.IsAny<string?>(),
            "evaluator",
            NotificationSoundEvents.ReturnedApplication,
            accountantId,
            It.IsAny<CancellationToken>()), Times.Once);

        // Must NEVER notify Client or Legal
        dispatcher.Verify(d => d.DispatchToUsersAsync(
            It.Is<IEnumerable<Guid>>(ids => ids.Contains(clientId)),
            It.IsAny<Guid?>(),
            It.IsAny<NotificationType>(),
            It.IsAny<string>(),
            It.IsAny<string>(),
            It.IsAny<string?>(),
            It.IsAny<string?>(),
            It.IsAny<string?>(),
            It.IsAny<string?>(),
            It.IsAny<Guid?>(),
            It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task ReturnOp_ToEvaluator_NotifiesEvaluatorOnly_AndDoesNotEmailClientCompliance()
    {
        var tenantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var opId = Guid.NewGuid();
        var cashierId = Guid.NewGuid();
        var evaluatorId = Guid.NewGuid();
        var clientId = Guid.NewGuid();

        var app = new EDGE.Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            UserId = clientId,
            ReferenceNumber = "REF-2026-002",
            Status = ApplicationStatus.PendingPayment,
            Histories = new List<ApplicationHistory>
            {
                new ApplicationHistory
                {
                    ApplicationId = appId,
                    PerformedByUserId = evaluatorId,
                    StaffName = "Eval Ana",
                    StaffRole = "Evaluator",
                    Action = "Evaluated",
                    Timestamp = DateTime.UtcNow.AddMinutes(-20)
                }
            }
        };

        var op = new OrderOfPayment
        {
            Id = opId,
            ApplicationId = appId,
            Status = OpStatus.Billed
        };

        var repo = new Mock<IApplicationFullRepository>();
        repo.Setup(r => r.GetOpByIdAsync(opId, It.IsAny<CancellationToken>())).ReturnsAsync(op);
        repo.Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        repo.Setup(r => r.UserExistsAsync(cashierId, It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var userRepo = new Mock<IUserRepository>();
        userRepo.Setup(r => r.GetStaffUserContextAsync(It.IsAny<string?>(), "Cashier", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(cashierId, "Cashier Ben", "Cashier"));

        var currentUser = new Mock<ICurrentUserService>();
        currentUser.SetupGet(c => c.UserId).Returns(cashierId.ToString());

        var emailSvc = new Mock<IApplicationEmailNotificationService>();
        var dispatcher = new Mock<IInAppNotificationDispatcher>();
        var uow = new Mock<IUnitOfWork>();

        var handler = new ReturnOpCommandHandler(
            repo.Object,
            uow.Object,
            currentUser.Object,
            userRepo.Object,
            emailSvc.Object,
            systemConfigRepository: null,
            notificationDispatcher: dispatcher.Object);

        var res = await handler.Handle(new ReturnOpCommand(opId, "Wrong amount", ReturnTarget.Evaluator), CancellationToken.None);

        Assert.True(res.Succeeded);
        // Critical fix verification: NEVER sends client compliance return email for internal OP return!
        emailSvc.Verify(e => e.SendApplicationReturnedForComplianceAsync(
            It.IsAny<Guid>(), It.IsAny<string?>(), It.IsAny<CancellationToken>()), Times.Never);

        dispatcher.Verify(d => d.DispatchToUsersAsync(
            It.Is<IEnumerable<Guid>>(ids => ids.SequenceEqual(new[] { evaluatorId })),
            tenantId,
            NotificationType.ApplicationReturned,
            It.Is<string>(t => t.Contains("OP Returned to Evaluator")),
            It.IsAny<string>(),
            It.IsAny<string?>(),
            It.IsAny<string?>(),
            "evaluator",
            NotificationSoundEvents.ReturnedApplication,
            cashierId,
            It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task ReturnOp_ToAccountant_NotifiesAccountantRoleOnly()
    {
        var tenantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var opId = Guid.NewGuid();
        var cashierId = Guid.NewGuid();

        var app = new EDGE.Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            ReferenceNumber = "REF-2026-003",
            Status = ApplicationStatus.PendingPayment
        };
        var op = new OrderOfPayment { Id = opId, ApplicationId = appId, Status = OpStatus.Billed };

        var repo = new Mock<IApplicationFullRepository>();
        repo.Setup(r => r.GetOpByIdAsync(opId, It.IsAny<CancellationToken>())).ReturnsAsync(op);
        repo.Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        repo.Setup(r => r.UserExistsAsync(cashierId, It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var userRepo = new Mock<IUserRepository>();
        userRepo.Setup(r => r.GetStaffUserContextAsync(It.IsAny<string?>(), "Cashier", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(cashierId, "Cashier Ben", "Cashier"));

        var currentUser = new Mock<ICurrentUserService>();
        currentUser.SetupGet(c => c.UserId).Returns(cashierId.ToString());

        var dispatcher = new Mock<IInAppNotificationDispatcher>();
        var handler = new ReturnOpCommandHandler(
            repo.Object,
            new Mock<IUnitOfWork>().Object,
            currentUser.Object,
            userRepo.Object,
            notificationDispatcher: dispatcher.Object);

        var res = await handler.Handle(new ReturnOpCommand(opId, "Fix OP UACS", ReturnTarget.Accountant), CancellationToken.None);

        Assert.True(res.Succeeded);
        dispatcher.Verify(d => d.DispatchToTenantRolesAsync(
            tenantId,
            It.Is<IEnumerable<string>>(roles => roles.SequenceEqual(new[] { "accountant" })),
            NotificationType.ApplicationReturned,
            It.IsAny<string>(),
            It.IsAny<string>(),
            It.IsAny<string?>(),
            It.IsAny<string?>(),
            NotificationSoundEvents.ReturnedApplication,
            null,
            cashierId,
            It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task SendMessage_NotifiesOnlyNonMutedActiveRecipients_ExcludingSender()
    {
        var senderId = Guid.NewGuid();
        var evaluatorRecipientId = Guid.NewGuid();
        var mutedUserId = Guid.NewGuid();
        var leftUserId = Guid.NewGuid();
        var convId = Guid.NewGuid();
        var tenantId = Guid.NewGuid();

        var sender = new User { Id = senderId, FirstName = "Legal", LastName = "Officer", Email = "legal@ntc.gov.ph" };
        var conversation = new Conversation
        {
            Id = convId,
            TenantId = tenantId,
            Type = ConversationType.Direct,
            Participants = new List<ConversationParticipant>
            {
                new ConversationParticipant { UserId = senderId, TenantId = tenantId, HasLeft = false, IsMuted = false },
                new ConversationParticipant { UserId = evaluatorRecipientId, TenantId = tenantId, HasLeft = false, IsMuted = false },
                new ConversationParticipant { UserId = mutedUserId, TenantId = tenantId, HasLeft = false, IsMuted = true },
                new ConversationParticipant { UserId = leftUserId, TenantId = tenantId, HasLeft = true, IsMuted = false },
            }
        };

        var convRepo = new Mock<IConversationRepository>();
        convRepo.Setup(r => r.GetByIdAsync(convId, It.IsAny<CancellationToken>())).ReturnsAsync(conversation);

        var currentUser = new Mock<ICurrentUserService>();
        currentUser.SetupGet(c => c.UserId).Returns(senderId.ToString());

        var userRepo = new Mock<IUserRepository>();
        userRepo.Setup(r => r.GetByIdAsync(senderId, It.IsAny<CancellationToken>())).ReturnsAsync(sender);
        userRepo.Setup(r => r.GetByAuthUserIdAsync(senderId.ToString(), It.IsAny<CancellationToken>())).ReturnsAsync(sender);
        userRepo.Setup(r => r.ResolveCurrentUserAsync(currentUser.Object, It.IsAny<CancellationToken>())).ReturnsAsync(sender);

        var chatNotif = new Mock<IChatNotificationService>();
        var dispatcher = new Mock<IInAppNotificationDispatcher>();
        var handler = new SendMessageCommandHandler(
            convRepo.Object,
            userRepo.Object,
            currentUser.Object,
            chatNotif.Object,
            new Mock<IUnitOfWork>().Object,
            dispatcher.Object);

        await handler.Handle(new SendMessageCommand(convId, "Please review attachment #2", MessageType.Text), CancellationToken.None);

        // Only evaluatorRecipientId gets personal chat notification (never sender, never muted, never left!)
        dispatcher.Verify(d => d.DispatchToUsersAsync(
            It.Is<IEnumerable<Guid>>(ids => ids.SequenceEqual(new[] { evaluatorRecipientId })),
            tenantId,
            NotificationType.ChatMessage,
            It.Is<string>(t => t.Contains("Legal Officer")),
            "Please review attachment #2",
            It.Is<string?>(u => u != null && u.Contains(convId.ToString())),
            convId.ToString(),
            null,
            NotificationSoundEvents.ChatMessage,
            senderId,
            It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task MarkNotificationRead_EnforcesCurrentUserOwnership()
    {
        var userId = Guid.NewGuid();
        var otherUsersNotifId = Guid.NewGuid();
        var user = new User { Id = userId, FirstName = "Eval", LastName = "One", Email = "eval@ntc.gov.ph" };

        var notifRepo = new Mock<IUserNotificationRepository>();
        notifRepo.Setup(r => r.MarkAsReadAsync(otherUsersNotifId, userId, It.IsAny<CancellationToken>())).ReturnsAsync(false);

        var currentUser = new Mock<ICurrentUserService>();
        currentUser.SetupGet(c => c.UserId).Returns(userId.ToString());

        var userRepo = new Mock<IUserRepository>();
        userRepo.Setup(r => r.GetByIdAsync(userId, It.IsAny<CancellationToken>())).ReturnsAsync(user);
        userRepo.Setup(r => r.GetByAuthUserIdAsync(userId.ToString(), It.IsAny<CancellationToken>())).ReturnsAsync(user);
        userRepo.Setup(r => r.ResolveCurrentUserAsync(currentUser.Object, It.IsAny<CancellationToken>())).ReturnsAsync(user);

        var uow = new Mock<IUnitOfWork>();
        var handler = new MarkNotificationReadCommandHandler(notifRepo.Object, userRepo.Object, currentUser.Object, uow.Object);

        var res = await handler.Handle(new MarkNotificationReadCommand(otherUsersNotifId), CancellationToken.None);

        Assert.False(res.Succeeded);
        uow.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public void NotificationQueryValidators_RejectInvalidPagination()
    {
        var validator = new GetMyNotificationsQueryValidator();
        Assert.False(validator.Validate(new GetMyNotificationsQuery(PageNumber: 0, PageSize: 20)).IsValid);
        Assert.False(validator.Validate(new GetMyNotificationsQuery(PageNumber: 1, PageSize: 150)).IsValid);
        Assert.True(validator.Validate(new GetMyNotificationsQuery(PageNumber: 1, PageSize: 20)).IsValid);
    }
}
