using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Microsoft.Extensions.Logging;
using Moq;
using Xunit;
using EDGE.Application.Applications.Commands.DeleteApplicantRequirement;
using EDGE.Application.Applications.Commands.UploadApplicantRequirement;
using EDGE.Application.Applications.Queries.GetApplicantRequirements;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.UnitTests.Applications;

public class MultiAttachmentRequirementTests
{
    private readonly Mock<IApplicationFullRepository> _mockAppRepo = new();
    private readonly Mock<IRequirementRepository> _mockReqRepo = new();
    private readonly Mock<IServiceRepository> _mockServiceRepo = new();
    private readonly Mock<IStoredFileRepository> _mockStoredFileRepo = new();
    private readonly Mock<ITenantContextService> _mockTenantContext = new();
    private readonly Mock<ICurrentUserService> _mockCurrentUserService = new();
    private readonly Mock<IUserRepository> _mockUserRepo = new();
    private readonly Mock<IUnitOfWork> _mockUnitOfWork = new();
    private readonly Mock<ILogger<UploadApplicantRequirementCommandHandler>> _mockUploadLogger = new();
    private readonly Mock<ILogger<DeleteApplicantRequirementCommandHandler>> _mockDeleteLogger = new();

    private UploadApplicantRequirementCommandHandler CreateUploadHandler() =>
        new(
            _mockAppRepo.Object,
            _mockReqRepo.Object,
            _mockServiceRepo.Object,
            _mockTenantContext.Object,
            _mockCurrentUserService.Object,
            _mockUserRepo.Object,
            _mockUnitOfWork.Object,
            _mockUploadLogger.Object);

    private DeleteApplicantRequirementCommandHandler CreateDeleteHandler() =>
        new(
            _mockAppRepo.Object,
            _mockCurrentUserService.Object,
            _mockUserRepo.Object,
            _mockTenantContext.Object,
            _mockUnitOfWork.Object,
            _mockDeleteLogger.Object);

    private GetApplicantRequirementsQueryHandler CreateGetHandler() =>
        new(
            _mockAppRepo.Object,
            _mockReqRepo.Object,
            _mockServiceRepo.Object,
            _mockStoredFileRepo.Object);

    [Fact]
    public async Task Upload_SecondDifferentFileForSameRequirement_AppendsNewRowWithoutOverwritingFirst()
    {
        var tenantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var applicantId = Guid.NewGuid();
        var ownerId = Guid.NewGuid();
        var reqId = Guid.NewGuid();
        var file1Id = Guid.NewGuid();
        var file2Id = Guid.NewGuid();

        var existingPage1 = new ApplicationRequirement
        {
            Id = Guid.NewGuid(),
            ApplicationId = appId,
            ApplicantId = applicantId,
            RequirementId = reqId,
            StoredFileId = file1Id,
            TenantId = tenantId,
            Url = $"/api/v2/tenants/{tenantId}/storage/files/{file1Id}"
        };

        var app = new Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            UserId = ownerId,
            CreatedBy = ownerId.ToString(),
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new() { ApplicationId = appId, ApplicantId = applicantId, Applicant = new Applicant { Id = applicantId, TenantId = tenantId } }
            },
            ApplicationRequirements = new List<ApplicationRequirement> { existingPage1 }
        };

        _mockAppRepo.Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        _mockAppRepo.Setup(r => r.GetApplicantRequirementsAsync(appId, applicantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ApplicationRequirement> { existingPage1 });
        _mockTenantContext.Setup(t => t.IsUserActiveMemberAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _mockReqRepo.Setup(r => r.GetRequirementByIdAsync(reqId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Requirement { Id = reqId, Name = "SEC Registration" });

        ApplicationRequirement? addedRow = null;
        _mockAppRepo
            .Setup(r => r.AddApplicationRequirementAsync(It.IsAny<ApplicationRequirement>(), It.IsAny<CancellationToken>()))
            .Callback<ApplicationRequirement, CancellationToken>((ar, _) => addedRow = ar)
            .Returns(Task.CompletedTask);

        var result = await CreateUploadHandler().Handle(new UploadApplicantRequirementCommand
        {
            ApplicationId = appId,
            ApplicantId = applicantId,
            RequirementId = reqId,
            StoredFileId = file2Id
        }, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        addedRow.Should().NotBeNull();
        addedRow!.StoredFileId.Should().Be(file2Id);
        result.Data.Should().Be(addedRow.Id);
        existingPage1.StoredFileId.Should().Be(file1Id);
        _mockAppRepo.Verify(r => r.AddApplicationRequirementAsync(It.IsAny<ApplicationRequirement>(), It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Upload_DuplicateStoredFileIdForSameRequirement_IsIdempotent()
    {
        var tenantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var applicantId = Guid.NewGuid();
        var reqId = Guid.NewGuid();
        var file1Id = Guid.NewGuid();

        var existing = new ApplicationRequirement
        {
            Id = Guid.NewGuid(),
            ApplicationId = appId,
            ApplicantId = applicantId,
            RequirementId = reqId,
            StoredFileId = file1Id,
            TenantId = tenantId,
            Url = $"/api/v2/tenants/{tenantId}/storage/files/{file1Id}"
        };

        var app = new Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new() { ApplicationId = appId, ApplicantId = applicantId, Applicant = new Applicant { Id = applicantId, TenantId = tenantId } }
            },
            ApplicationRequirements = new List<ApplicationRequirement> { existing }
        };

        _mockAppRepo.Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        _mockAppRepo.Setup(r => r.GetApplicantRequirementsAsync(appId, applicantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ApplicationRequirement> { existing });
        _mockTenantContext.Setup(t => t.IsUserActiveMemberAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _mockReqRepo.Setup(r => r.GetRequirementByIdAsync(reqId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Requirement { Id = reqId, Name = "Valid ID" });

        var result = await CreateUploadHandler().Handle(new UploadApplicantRequirementCommand
        {
            ApplicationId = appId,
            ApplicantId = applicantId,
            RequirementId = reqId,
            StoredFileId = file1Id
        }, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Data.Should().Be(existing.Id);
        _mockAppRepo.Verify(r => r.AddApplicationRequirementAsync(It.IsAny<ApplicationRequirement>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Upload_ReplaceSubmittedRequirementId_UpdatesOnlyTargetRowAndLeavesSiblingUntouched()
    {
        var tenantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var applicantId = Guid.NewGuid();
        var reqId = Guid.NewGuid();
        var page1File = Guid.NewGuid();
        var page2File = Guid.NewGuid();
        var page2CroppedFile = Guid.NewGuid();

        var page1 = new ApplicationRequirement
        {
            Id = Guid.NewGuid(),
            ApplicationId = appId,
            ApplicantId = applicantId,
            RequirementId = reqId,
            StoredFileId = page1File,
            TenantId = tenantId,
            Url = $"/api/v2/tenants/{tenantId}/storage/files/{page1File}"
        };
        var page2 = new ApplicationRequirement
        {
            Id = Guid.NewGuid(),
            ApplicationId = appId,
            ApplicantId = applicantId,
            RequirementId = reqId,
            StoredFileId = page2File,
            TenantId = tenantId,
            Url = $"/api/v2/tenants/{tenantId}/storage/files/{page2File}"
        };

        var app = new Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new() { ApplicationId = appId, ApplicantId = applicantId, Applicant = new Applicant { Id = applicantId, TenantId = tenantId } }
            },
            ApplicationRequirements = new List<ApplicationRequirement> { page1, page2 }
        };

        _mockAppRepo.Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        _mockAppRepo.Setup(r => r.GetApplicantRequirementsAsync(appId, applicantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ApplicationRequirement> { page1, page2 });
        _mockTenantContext.Setup(t => t.IsUserActiveMemberAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _mockReqRepo.Setup(r => r.GetRequirementByIdAsync(reqId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Requirement { Id = reqId, Name = "Multi-page Permit" });

        var result = await CreateUploadHandler().Handle(new UploadApplicantRequirementCommand
        {
            ApplicationId = appId,
            ApplicantId = applicantId,
            RequirementId = reqId,
            StoredFileId = page2CroppedFile,
            ReplaceSubmittedRequirementId = page2.Id
        }, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Data.Should().Be(page2.Id);
        page1.StoredFileId.Should().Be(page1File);
        page2.StoredFileId.Should().Be(page2CroppedFile);
        _mockAppRepo.Verify(r => r.AddApplicationRequirementAsync(It.IsAny<ApplicationRequirement>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Upload_ReplaceExistingTrue_UpdatesFirstAndDeletesExtras()
    {
        var tenantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var applicantId = Guid.NewGuid();
        var reqId = Guid.NewGuid();
        var newPhotoId = Guid.NewGuid();

        var photo1 = new ApplicationRequirement
        {
            Id = Guid.NewGuid(),
            ApplicationId = appId,
            ApplicantId = applicantId,
            RequirementId = reqId,
            StoredFileId = Guid.NewGuid(),
            TenantId = tenantId,
            CreatedAt = DateTime.UtcNow.AddMinutes(-5)
        };
        var photoExtra = new ApplicationRequirement
        {
            Id = Guid.NewGuid(),
            ApplicationId = appId,
            ApplicantId = applicantId,
            RequirementId = reqId,
            StoredFileId = Guid.NewGuid(),
            TenantId = tenantId,
            CreatedAt = DateTime.UtcNow.AddMinutes(-1)
        };

        var app = new Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new() { ApplicationId = appId, ApplicantId = applicantId, Applicant = new Applicant { Id = applicantId, TenantId = tenantId } }
            },
            ApplicationRequirements = new List<ApplicationRequirement> { photo1, photoExtra }
        };

        _mockAppRepo.Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        _mockAppRepo.Setup(r => r.GetApplicantRequirementsAsync(appId, applicantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ApplicationRequirement> { photo1, photoExtra });
        _mockTenantContext.Setup(t => t.IsUserActiveMemberAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _mockReqRepo.Setup(r => r.GetRequirementByIdAsync(reqId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Requirement { Id = reqId, Name = "1x1 ID Picture" });

        var result = await CreateUploadHandler().Handle(new UploadApplicantRequirementCommand
        {
            ApplicationId = appId,
            ApplicantId = applicantId,
            RequirementId = reqId,
            StoredFileId = newPhotoId,
            ReplaceExisting = true
        }, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Data.Should().Be(photo1.Id);
        photo1.StoredFileId.Should().Be(newPhotoId);
        _mockAppRepo.Verify(r => r.DeleteApplicationRequirementAsync(photoExtra, It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Upload_ExceedingMax15AttachmentsPerRequirement_ReturnsFailure()
    {
        var tenantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var applicantId = Guid.NewGuid();
        var reqId = Guid.NewGuid();

        var existing15 = new List<ApplicationRequirement>();
        for (int i = 0; i < 15; i++)
        {
            existing15.Add(new ApplicationRequirement
            {
                Id = Guid.NewGuid(),
                ApplicationId = appId,
                ApplicantId = applicantId,
                RequirementId = reqId,
                StoredFileId = Guid.NewGuid(),
                TenantId = tenantId
            });
        }

        var app = new Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new() { ApplicationId = appId, ApplicantId = applicantId, Applicant = new Applicant { Id = applicantId, TenantId = tenantId } }
            },
            ApplicationRequirements = existing15
        };

        _mockAppRepo.Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        _mockAppRepo.Setup(r => r.GetApplicantRequirementsAsync(appId, applicantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(existing15);
        _mockTenantContext.Setup(t => t.IsUserActiveMemberAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(true);
        _mockReqRepo.Setup(r => r.GetRequirementByIdAsync(reqId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Requirement { Id = reqId, Name = "Supporting Pages" });

        var result = await CreateUploadHandler().Handle(new UploadApplicantRequirementCommand
        {
            ApplicationId = appId,
            ApplicantId = applicantId,
            RequirementId = reqId,
            StoredFileId = Guid.NewGuid()
        }, CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.Message.Should().Contain("Maximum of 15 attachments");
        _mockAppRepo.Verify(r => r.AddApplicationRequirementAsync(It.IsAny<ApplicationRequirement>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Delete_OwnerInReturnedStatus_DeletesTargetAttachment()
    {
        var tenantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var applicantId = Guid.NewGuid();
        var ownerId = Guid.NewGuid();
        var targetId = Guid.NewGuid();

        var target = new ApplicationRequirement
        {
            Id = targetId,
            ApplicationId = appId,
            ApplicantId = applicantId,
            RequirementId = Guid.NewGuid(),
            StoredFileId = Guid.NewGuid(),
            TenantId = tenantId
        };

        var app = new Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            UserId = ownerId,
            CreatedBy = ownerId.ToString(),
            Status = ApplicationStatus.Returned,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new() { ApplicationId = appId, ApplicantId = applicantId, Applicant = new Applicant { Id = applicantId } }
            },
            ApplicationRequirements = new List<ApplicationRequirement> { target }
        };

        _mockAppRepo.Setup(r => r.GetByIdWithDetailsAsync(appId, false, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        _mockAppRepo.Setup(r => r.GetApplicantRequirementsAsync(appId, applicantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ApplicationRequirement> { target });
        _mockTenantContext.Setup(t => t.IsUserActiveMemberAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(false);
        _mockTenantContext.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>())).ReturnsAsync(false);
        _mockCurrentUserService.Setup(u => u.UserId).Returns(ownerId.ToString());

        var result = await CreateDeleteHandler().Handle(
            new DeleteApplicantRequirementCommand(appId, applicantId, targetId),
            CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        _mockAppRepo.Verify(r => r.DeleteApplicationRequirementAsync(target, It.IsAny<CancellationToken>()), Times.Once);
        _mockUnitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Delete_OwnerWhenApplicationIsAlreadyApproved_IsRejected()
    {
        var tenantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var applicantId = Guid.NewGuid();
        var ownerId = Guid.NewGuid();
        var targetId = Guid.NewGuid();

        var app = new Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            UserId = ownerId,
            CreatedBy = ownerId.ToString(),
            Status = ApplicationStatus.Approved,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new() { ApplicationId = appId, ApplicantId = applicantId, Applicant = new Applicant { Id = applicantId } }
            }
        };

        _mockAppRepo.Setup(r => r.GetByIdWithDetailsAsync(appId, false, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        _mockTenantContext.Setup(t => t.IsUserActiveMemberAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(false);
        _mockTenantContext.Setup(t => t.IsCurrentUserSuperAdminAsync(It.IsAny<CancellationToken>())).ReturnsAsync(false);
        _mockCurrentUserService.Setup(u => u.UserId).Returns(ownerId.ToString());

        var result = await CreateDeleteHandler().Handle(
            new DeleteApplicantRequirementCommand(appId, applicantId, targetId),
            CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.Message.Should().Contain("only be removed while");
        _mockAppRepo.Verify(r => r.DeleteApplicationRequirementAsync(It.IsAny<ApplicationRequirement>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Delete_TenantStaffInEvaluatingStatus_DeletesTargetAttachment()
    {
        var tenantId = Guid.NewGuid();
        var appId = Guid.NewGuid();
        var applicantId = Guid.NewGuid();
        var targetId = Guid.NewGuid();

        var target = new ApplicationRequirement
        {
            Id = targetId,
            ApplicationId = appId,
            ApplicantId = applicantId,
            RequirementId = Guid.NewGuid(),
            StoredFileId = Guid.NewGuid(),
            TenantId = tenantId
        };

        var app = new Domain.Entities.Application
        {
            Id = appId,
            TenantId = tenantId,
            Status = ApplicationStatus.Evaluating,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new() { ApplicationId = appId, ApplicantId = applicantId, Applicant = new Applicant { Id = applicantId } }
            },
            ApplicationRequirements = new List<ApplicationRequirement> { target }
        };

        _mockAppRepo.Setup(r => r.GetByIdWithDetailsAsync(appId, false, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        _mockAppRepo.Setup(r => r.GetApplicantRequirementsAsync(appId, applicantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ApplicationRequirement> { target });
        _mockTenantContext.Setup(t => t.IsUserActiveMemberAsync(tenantId, It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var result = await CreateDeleteHandler().Handle(
            new DeleteApplicantRequirementCommand(appId, applicantId, targetId),
            CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        _mockAppRepo.Verify(r => r.DeleteApplicationRequirementAsync(target, It.IsAny<CancellationToken>()), Times.Once);
        _mockUnitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task GetApplicantRequirements_MultipleFilesPerRequirement_GroupsAttachmentsAndPreservesFlatFields()
    {
        var appId = Guid.NewGuid();
        var applicantId = Guid.NewGuid();
        var serviceId = Guid.NewGuid();
        var variantId = Guid.NewGuid();
        var reqId = Guid.NewGuid();
        var svrId = Guid.NewGuid();
        var file1Id = Guid.NewGuid();
        var file2Id = Guid.NewGuid();

        var page1 = new ApplicationRequirement
        {
            Id = Guid.NewGuid(),
            ApplicationId = appId,
            ApplicantId = applicantId,
            RequirementId = reqId,
            ServiceVariantRequirementId = svrId,
            StoredFileId = file1Id,
            StoredFile = new StoredFile { Id = file1Id, FileName = "page1.jpg", ContentType = "image/jpeg", FileSizeBytes = 102400 },
            Url = $"/api/v2/storage/files/{file1Id}",
            CreatedAt = DateTime.UtcNow.AddMinutes(-2)
        };
        var page2 = new ApplicationRequirement
        {
            Id = Guid.NewGuid(),
            ApplicationId = appId,
            ApplicantId = applicantId,
            RequirementId = reqId,
            ServiceVariantRequirementId = svrId,
            StoredFileId = file2Id,
            StoredFile = new StoredFile { Id = file2Id, FileName = "page2.jpg", ContentType = "image/jpeg", FileSizeBytes = 204800 },
            Url = $"/api/v2/storage/files/{file2Id}",
            CreatedAt = DateTime.UtcNow.AddMinutes(-1)
        };

        var app = new Domain.Entities.Application
        {
            Id = appId,
            ApplicationApplicants = new List<ApplicationApplicant>
            {
                new()
                {
                    ApplicationId = appId,
                    ApplicantId = applicantId,
                    Applicant = new Applicant { Id = applicantId, ServiceId = serviceId, ServiceVariantId = variantId }
                }
            },
            ApplicationRequirements = new List<ApplicationRequirement> { page2, page1 }
        };

        _mockAppRepo.Setup(r => r.GetByIdWithDetailsAsync(appId, It.IsAny<CancellationToken>())).ReturnsAsync(app);
        _mockReqRepo.Setup(r => r.GetServiceVariantRequirementsAsync(serviceId, variantId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ServiceVariantRequirement>
            {
                new()
                {
                    Id = svrId,
                    RequirementId = reqId,
                    Requirement = new Requirement { Id = reqId, Name = "SEC Certificate" },
                    IsRequired = true
                }
            });

        var result = await CreateGetHandler().Handle(new GetApplicantRequirementsQuery(appId, applicantId), CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Data.Should().HaveCount(1);
        var item = result.Data![0];
        item.Attachments.Should().HaveCount(2);
        item.Attachments[0].SubmittedRequirementId.Should().Be(page1.Id);
        item.Attachments[0].FileName.Should().Be("page1.jpg");
        item.Attachments[1].SubmittedRequirementId.Should().Be(page2.Id);
        item.Attachments[1].FileName.Should().Be("page2.jpg");
        // Legacy flat fields populated from first attachment
        item.SubmittedRequirementId.Should().Be(page1.Id);
        item.StoredFileId.Should().Be(file1Id);
        item.FileName.Should().Be("page1.jpg");
    }
}
