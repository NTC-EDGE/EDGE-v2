using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Applications.Commands.ReturnSoa;
using EDGE.Application.Applications.Commands.UpdateApplicationServiceNotes;
using EDGE.Application.Applications.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.ServiceNotes;
using EDGE.Application.SoaNotes;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Infrastructure.Printing.Reports;
using EDGE.Infrastructure.Printing.Services;
using FluentAssertions;
using Moq;
using QuestPDF.Fluent;
using QuestPDF.Infrastructure;

namespace EDGE.Application.UnitTests.Applications;

public class ServiceNotesAndHandoffTests
{
    public ServiceNotesAndHandoffTests()
    {
        QuestPDF.Settings.License = LicenseType.Community;
    }

    [Fact]
    public void ServiceNoteDefaultResolver_PrefersTenantAndVariantDefaultOverFallbacks()
    {
        var serviceId = Guid.NewGuid();
        var variantId = Guid.NewGuid();
        var tenantId = Guid.NewGuid();

        var globalService = new ServiceNote
        {
            Id = Guid.NewGuid(),
            ServiceId = serviceId,
            ServiceVariantId = null,
            TenantId = null,
            IsDefault = true,
            Notes = "Global service default"
        };

        var globalVariant = new ServiceNote
        {
            Id = Guid.NewGuid(),
            ServiceId = serviceId,
            ServiceVariantId = variantId,
            TenantId = null,
            IsDefault = true,
            Notes = "Global variant default"
        };

        var tenantService = new ServiceNote
        {
            Id = Guid.NewGuid(),
            ServiceId = serviceId,
            ServiceVariantId = null,
            TenantId = tenantId,
            IsDefault = true,
            Notes = "Tenant service default"
        };

        var tenantVariant = new ServiceNote
        {
            Id = Guid.NewGuid(),
            ServiceId = serviceId,
            ServiceVariantId = variantId,
            TenantId = tenantId,
            IsDefault = true,
            Notes = "<b>Tenant + Variant</b> default"
        };

        var resolvedAll = ServiceNoteDefaultResolver.ResolveDefault(
            new[] { globalService, globalVariant, tenantService, tenantVariant },
            serviceId,
            variantId,
            tenantId);
        resolvedAll.Should().NotBeNull();
        resolvedAll!.Id.Should().Be(tenantVariant.Id);

        // When tenant+variant is absent, falls back to tenant service-wide default
        var resolvedWithoutTenantVariant = ServiceNoteDefaultResolver.ResolveDefault(
            new[] { globalService, globalVariant, tenantService },
            serviceId,
            variantId,
            tenantId);
        resolvedWithoutTenantVariant.Should().NotBeNull();
        resolvedWithoutTenantVariant!.Id.Should().Be(tenantService.Id);

        // When no tenant-specific note exists, prefers global variant over global service
        var resolvedGlobalOnly = ServiceNoteDefaultResolver.ResolveDefault(
            new[] { globalService, globalVariant },
            serviceId,
            variantId,
            tenantId);
        resolvedGlobalOnly.Should().NotBeNull();
        resolvedGlobalOnly!.Id.Should().Be(globalVariant.Id);
    }

    [Fact]
    public void SoaNoteDefaultResolver_PrefersServiceSpecificDefaultOverTenantWide()
    {
        var serviceId = Guid.NewGuid();
        var tenantId = Guid.NewGuid();

        var tenantDefault = new SoaNote
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            ServiceId = null,
            Code = "DEFAULT",
            Title = "Default Regional Terms",
            Notes = "Pay within 15 days."
        };

        var serviceDefault = new SoaNote
        {
            Id = Guid.NewGuid(),
            TenantId = tenantId,
            ServiceId = serviceId,
            Code = "DEFAULT",
            Title = "Exam Default SOA Terms",
            Notes = "<b>Bring valid ID</b> on examination day."
        };

        var resolvedForService = SoaNoteDefaultResolver.ResolveDefault(
            new[] { tenantDefault, serviceDefault },
            serviceId);
        resolvedForService.Should().NotBeNull();
        resolvedForService!.Id.Should().Be(serviceDefault.Id);

        var resolvedForOtherService = SoaNoteDefaultResolver.ResolveDefault(
            new[] { tenantDefault, serviceDefault },
            Guid.NewGuid());
        resolvedForOtherService.Should().NotBeNull();
        resolvedForOtherService!.Id.Should().Be(tenantDefault.Id);
    }

    [Fact]
    public async Task UpdateApplicationServiceNotes_AllowsRichTextEditDuringEvaluation()
    {
        var appId = Guid.NewGuid();
        var noteId = Guid.NewGuid();
        var app = new EDGE.Domain.Entities.Application
        {
            Id = appId,
            Status = ApplicationStatus.Evaluating,
            IsServiceNotesLocked = false
        };

        var appRepo = new Mock<IApplicationFullRepository>();
        appRepo.Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(app);
        appRepo.Setup(r => r.AddApplicationHistoryAsync(It.IsAny<ApplicationHistory>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);

        var noteRepo = new Mock<IServiceNoteRepository>();
        noteRepo.Setup(r => r.GetByIdAsync(noteId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new ServiceNote { Id = noteId, Notes = "Template" });

        var userRepo = new Mock<IUserRepository>();
        userRepo.Setup(r => r.GetStaffUserContextAsync(It.IsAny<string?>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(Guid.NewGuid(), "Jane Evaluator", "Evaluator"));

        var currentUser = new Mock<ICurrentUserService>();
        currentUser.SetupGet(c => c.UserId).Returns(Guid.NewGuid().ToString());

        var uow = new Mock<IUnitOfWork>();
        uow.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>())).ReturnsAsync(1);

        var handler = new UpdateApplicationServiceNotesCommandHandler(
            appRepo.Object,
            noteRepo.Object,
            userRepo.Object,
            currentUser.Object,
            uow.Object);

        const string richMarkup = "<b>Valid for 3 years.</b> <span style=\"color:#DC2626\">Non-transferable.</span>";

        var result = await handler.Handle(
            new UpdateApplicationServiceNotesCommand(appId, richMarkup, ServiceNoteId: noteId),
            CancellationToken.None);

        result.ServiceNotes.Should().Be(richMarkup);
        result.ServiceNoteId.Should().Be(noteId);
        result.IsServiceNotesLocked.Should().BeFalse();
        result.WasAmended.Should().BeFalse();
        app.ServiceNotes.Should().Be(richMarkup);
        appRepo.Verify(r => r.AddApplicationHistoryAsync(
            It.Is<ApplicationHistory>(h => h.IsInternalOnly && h.Action == "Service Notes Updated"),
            It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task UpdateApplicationServiceNotes_BlocksNonAmendmentAndDeletionOnceLocked()
    {
        var appId = Guid.NewGuid();
        var app = new EDGE.Domain.Entities.Application
        {
            Id = appId,
            Status = ApplicationStatus.Completed,
            IsServiceNotesLocked = true,
            ServiceNotes = "<b>Approved terms</b>"
        };

        var appRepo = new Mock<IApplicationFullRepository>();
        appRepo.Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(app);

        var noteRepo = new Mock<IServiceNoteRepository>();
        var userRepo = new Mock<IUserRepository>();
        userRepo.Setup(r => r.GetStaffUserContextAsync(It.IsAny<string?>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(Guid.NewGuid(), "Regional Admin", "Admin"));

        var currentUser = new Mock<ICurrentUserService>();
        currentUser.SetupGet(c => c.UserId).Returns(Guid.NewGuid().ToString());

        var uow = new Mock<IUnitOfWork>();

        var handler = new UpdateApplicationServiceNotesCommandHandler(
            appRepo.Object,
            noteRepo.Object,
            userRepo.Object,
            currentUser.Object,
            uow.Object);

        // 1. Direct edit without amendment flag is blocked
        var actDirect = () => handler.Handle(
            new UpdateApplicationServiceNotesCommand(appId, "Tampered notes", IsAmendment: false),
            CancellationToken.None);
        await actDirect.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*locked after approval*");

        // 2. Deleting / clearing approved notes even with IsAmendment=true is blocked
        var actDelete = () => handler.Handle(
            new UpdateApplicationServiceNotesCommand(appId, "<b>   </b>", IsAmendment: true, AmendmentReason: "Attempting deletion"),
            CancellationToken.None);
        await actDelete.Should().ThrowAsync<InvalidOperationException>()
            .WithMessage("*cannot be deleted or cleared*");

        // 3. Authorized admin amendment with reason succeeds and writes CorrectionAuditTrail + ApplicationHistory
        appRepo.Setup(r => r.AddCorrectionAuditTrailAsync(It.IsAny<CorrectionAuditTrail>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        appRepo.Setup(r => r.AddApplicationHistoryAsync(It.IsAny<ApplicationHistory>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        uow.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>())).ReturnsAsync(1);

        var amended = await handler.Handle(
            new UpdateApplicationServiceNotesCommand(
                appId,
                "<b>Approved terms</b> <i>(Updated per Memo 2026-04)</i>",
                IsAmendment: true,
                AmendmentReason: "Directive Memo 2026-04 requires updated condition clause"),
            CancellationToken.None);

        amended.WasAmended.Should().BeTrue();
        amended.IsServiceNotesLocked.Should().BeTrue();
        app.ServiceNotes.Should().Contain("Memo 2026-04");
        appRepo.Verify(r => r.AddCorrectionAuditTrailAsync(
            It.Is<CorrectionAuditTrail>(t => t.Category == "Service Notes Amendment" && t.OldValue == "<b>Approved terms</b>"),
            It.IsAny<CancellationToken>()), Times.Once);
        appRepo.Verify(r => r.AddApplicationHistoryAsync(
            It.Is<ApplicationHistory>(h => h.IsInternalOnly && h.Action == "Service Notes Amended"),
            It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public void StatementOfAccountPrintMapper_NeverLeaksInternalAppRemarksIntoSoaNotes()
    {
        var app = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ApplicationNumber = "APP-2026-001",
            Remarks = "INTERNAL ONLY: Evaluator please double check antenna height"
        };

        var soa = new StatementOfAccount
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            SoaNumber = "SOA-2026-001",
            Remarks = null,
            SoaNote = null,
            TotalAmount = 500m,
            DueDate = DateTime.UtcNow.AddDays(15),
            LineItems = new List<SoaLineItem>()
        };

        var printModel = StatementOfAccountPrintMapper.MapToPrintModel(soa: soa, app: app);

        printModel.Remarks.Should().BeEmpty();
        printModel.Remarks.Should().NotContain("INTERNAL ONLY");
    }

    [Fact]
    public void IssuedDocumentPrintMapper_AndQuestPdfReport_RenderRichTextServiceNotes()
    {
        var app = new EDGE.Domain.Entities.Application
        {
            Id = Guid.NewGuid(),
            ApplicationNumber = "APP-2026-099",
            ReferenceNumber = "REF-2026-099",
            ServiceNotes = "<b>Subject to NTC rules.</b> <span style=\"color:#1D4ED8\"><i>Keep posted on premises.</i></span>"
        };

        var doc = new IssuedDocumentDetail
        {
            Id = Guid.NewGuid(),
            ApplicationId = app.Id,
            DocumentType = "License",
            FormNumber = "NTC-R07-2026-FORM-0099",
            LicenseNumber = "RSL-2026-0099",
            IssueDate = DateTime.UtcNow,
            ExpiryDate = DateTime.UtcNow.AddYears(3),
            ServiceNotes = null
        };

        var model = IssuedDocumentPrintMapper.MapToPrintModel(
            doc,
            app,
            defaultServiceNotes: "Fallback default note");

        model.Notes.Should().Be(app.ServiceNotes);

        var pdfBytes = new IssuedDocumentReport(model).GeneratePdf();
        pdfBytes.Should().NotBeNull();
        pdfBytes.Length.Should().BeGreaterThan(1000);
    }

    [Fact]
    public async Task ReturnSoaCommandHandler_BlocksReturnAfterPayment_AndPreservesNotesOnValidReturn()
    {
        var paidAppId = Guid.NewGuid();
        var paidSoaId = Guid.NewGuid();
        var paidApp = new EDGE.Domain.Entities.Application
        {
            Id = paidAppId,
            Status = ApplicationStatus.PendingPayment,
            OrdersOfPayment = new List<OrderOfPayment>
            {
                new OrderOfPayment { Id = Guid.NewGuid(), Status = OpStatus.Paid }
            }
        };
        var paidSoa = new StatementOfAccount
        {
            Id = paidSoaId,
            ApplicationId = paidAppId,
            Application = paidApp,
            Status = SoaStatus.Approved,
            Remarks = "Official SOA terms"
        };

        var repo = new Mock<IApplicationFullRepository>();
        repo.Setup(r => r.GetSoaByIdAsync(paidSoaId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(paidSoa);

        var uow = new Mock<IUnitOfWork>();
        var currentUser = new Mock<ICurrentUserService>();
        currentUser.SetupGet(c => c.UserId).Returns(Guid.NewGuid().ToString());
        var userRepo = new Mock<IUserRepository>();
        userRepo.Setup(r => r.GetStaffUserContextAsync(It.IsAny<string?>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new StaffUserContext(Guid.NewGuid(), "Acct Officer", "Accountant"));

        var handler = new ReturnSoaCommandHandler(repo.Object, uow.Object, currentUser.Object, userRepo.Object);

        var blockedRes = await handler.Handle(
            new ReturnSoaCommand(paidSoaId, "Attempt return after payment", paidAppId),
            CancellationToken.None);

        blockedRes.Succeeded.Should().BeFalse();
        blockedRes.Message.Should().Contain("after payment");

        // Valid return before payment preserves SOA remarks & ServiceNotes, and unlocks ServiceNotes for evaluator revision
        var pendingAppId = Guid.NewGuid();
        var pendingSoaId = Guid.NewGuid();
        var pendingApp = new EDGE.Domain.Entities.Application
        {
            Id = pendingAppId,
            Status = ApplicationStatus.ForAccountant,
            ServiceNotes = "<b>Custom service note</b>",
            IsServiceNotesLocked = true,
            OrdersOfPayment = new List<OrderOfPayment>(),
            StatementsOfAccount = new List<StatementOfAccount>()
        };
        var pendingSoa = new StatementOfAccount
        {
            Id = pendingSoaId,
            ApplicationId = pendingAppId,
            Application = pendingApp,
            Status = SoaStatus.ForOrderOfPayment,
            Remarks = "<b>Official SOA payment instructions</b>"
        };
        pendingApp.StatementsOfAccount.Add(pendingSoa);

        repo.Setup(r => r.GetSoaByIdAsync(pendingSoaId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(pendingSoa);
        repo.Setup(r => r.AddSoaHistoryAsync(It.IsAny<SoaHistory>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        repo.Setup(r => r.AddApplicationHistoryAsync(It.IsAny<ApplicationHistory>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        uow.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>())).ReturnsAsync(1);

        var validRes = await handler.Handle(
            new ReturnSoaCommand(pendingSoaId, "Please recompute frequency fee", pendingAppId),
            CancellationToken.None);

        validRes.Succeeded.Should().BeTrue();
        pendingSoa.Remarks.Should().Be("<b>Official SOA payment instructions</b>");
        pendingApp.ServiceNotes.Should().Be("<b>Custom service note</b>");
        pendingApp.IsServiceNotesLocked.Should().BeFalse();
    }

    [Fact]
    public void OfficerHandoffHelper_FiltersInternalHistoryForClients_AndExtractsLatestOfficerHandoff()
    {
        var now = DateTime.UtcNow;
        var histories = new List<ApplicationHistory>
        {
            new ApplicationHistory
            {
                Id = Guid.NewGuid(),
                Action = "Application Submitted",
                ToStatus = ApplicationStatus.Submitted,
                StaffName = "Juan Applicant",
                StaffRole = "Applicant",
                Remarks = "Submitted online.",
                IsInternalOnly = false,
                Timestamp = now.AddHours(-3)
            },
            new ApplicationHistory
            {
                Id = Guid.NewGuid(),
                Action = "Approved & Forwarded to Accountant",
                FromStatus = ApplicationStatus.Evaluating,
                ToStatus = ApplicationStatus.ForAccountant,
                StaffName = "Maria Evaluator",
                StaffRole = "Evaluator",
                Remarks = "Checked all 3 radio units; DST applied per 2026 circular.",
                IsInternalOnly = true,
                TargetStage = "Accountant",
                Timestamp = now.AddHours(-1)
            },
            new ApplicationHistory
            {
                Id = Guid.NewGuid(),
                Action = "Started evaluation process.",
                ToStatus = ApplicationStatus.Evaluating,
                StaffName = "Maria Evaluator",
                StaffRole = "Evaluator",
                Remarks = "Started evaluation process.",
                IsInternalOnly = false,
                Timestamp = now.AddHours(-2)
            }
        };

        var clientVisible = OfficerHandoffHelper.FilterForClient(histories);
        clientVisible.Should().NotContain(h => h.IsInternalOnly);
        clientVisible.Should().NotContain(h => h.Remarks != null && h.Remarks.Contains("DST applied"));

        var latestHandoff = OfficerHandoffHelper.ExtractLatestOfficerHandoff(histories);
        latestHandoff.Should().NotBeNull();
        latestHandoff!.StaffName.Should().Be("Maria Evaluator");
        latestHandoff.StaffRole.Should().Be("Evaluator");
        latestHandoff.TargetStage.Should().Be("Accountant");
        latestHandoff.Remarks.Should().Contain("Checked all 3 radio units");
        latestHandoff.IsReturn.Should().BeFalse();
    }
}
