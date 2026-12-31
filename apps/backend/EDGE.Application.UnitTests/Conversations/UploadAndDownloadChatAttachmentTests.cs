using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using FluentAssertions;
using Moq;
using Xunit;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Conversations.Commands.DeleteAttachment;
using EDGE.Application.Conversations.Commands.UploadAttachment;
using EDGE.Application.Conversations.Queries.DownloadAttachment;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.UnitTests.Conversations;

public class UploadAndDownloadChatAttachmentTests
{
    [Fact]
    public async Task UploadAttachment_ShouldEncryptStoreAndReturnConversationDownloadPath_ForParticipantOfficer()
    {
        var userId = Guid.NewGuid();
        var tenantId = Guid.NewGuid();
        var convId = Guid.NewGuid();
        var tenant = new Tenant { Id = tenantId, Name = "Region VII", IsActive = true };
        var officer = new User { Id = userId, FirstName = "Maria", LastName = "Santos" };
        var conv = new Conversation
        {
            Id = convId,
            TenantId = tenantId,
            Participants = new List<ConversationParticipant>
            {
                new() { ConversationId = convId, UserId = userId, TenantId = tenantId, Role = ParticipantRole.Owner }
            }
        };

        var convRepo = new Mock<IConversationRepository>();
        convRepo.Setup(r => r.GetByIdAsync(convId, It.IsAny<CancellationToken>())).ReturnsAsync(conv);

        var userRepo = new Mock<IUserRepository>();
        var currentUser = new Mock<ICurrentUserService>();
        userRepo.Setup(r => r.ResolveCurrentUserAsync(currentUser.Object, It.IsAny<CancellationToken>())).ReturnsAsync(officer);

        var memberRepo = new Mock<ITenantMemberRepository>();
        memberRepo.Setup(r => r.GetMembersByUserAsync(userId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = userId, TenantId = tenantId, Tenant = tenant, Role = new Role { Key = "evaluator", Name = "Evaluator" } }
            });

        var tenantRepo = new Mock<ITenantRepository>();
        var storageService = new Mock<IStorageService>();
        var encryptionService = new Mock<IFileEncryptionService>();
        encryptionService.Setup(e => e.EncryptStreamAsync(It.IsAny<Stream>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new EncryptedFileResult(new MemoryStream(Encoding.UTF8.GetBytes("cipher")), new byte[12], new byte[16]));

        StoredFile? persistedFile = null;
        var storedFileRepo = new Mock<IStoredFileRepository>();
        storedFileRepo.Setup(r => r.AddAsync(It.IsAny<StoredFile>(), It.IsAny<CancellationToken>()))
            .Callback<StoredFile, CancellationToken>((sf, _) => persistedFile = sf)
            .Returns(Task.CompletedTask);

        var uow = new Mock<IUnitOfWork>();

        var handler = new UploadChatAttachmentCommandHandler(
            convRepo.Object,
            userRepo.Object,
            memberRepo.Object,
            tenantRepo.Object,
            currentUser.Object,
            storageService.Object,
            encryptionService.Object,
            storedFileRepo.Object,
            uow.Object);

        using var ms = new MemoryStream(Encoding.UTF8.GetBytes("sample pdf bytes"));
        var result = await handler.Handle(
            new UploadChatAttachmentCommand(convId, ms, "memo.pdf", "application/pdf", ms.Length),
            CancellationToken.None);

        result.Should().NotBeNull();
        result.FileName.Should().Be("memo.pdf");
        result.FileExtension.Should().Be(".pdf");
        result.StoragePath.Should().Be($"/api/v2/chat/conversations/{convId}/attachments/{persistedFile!.Id}");
        storageService.Verify(s => s.UploadFileAsync(It.IsAny<string>(), It.IsAny<Stream>(), "application/pdf", It.IsAny<CancellationToken>()), Times.Once);
        uow.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task DownloadAttachment_ShouldThrowUnauthorized_ForNonParticipant()
    {
        var outsiderId = Guid.NewGuid();
        var tenantId = Guid.NewGuid();
        var convId = Guid.NewGuid();
        var fileId = Guid.NewGuid();
        var tenant = new Tenant { Id = tenantId, Name = "Region VII", IsActive = true };
        var outsider = new User { Id = outsiderId, IsSuperAdmin = false };
        var conv = new Conversation
        {
            Id = convId,
            TenantId = tenantId,
            Participants = new List<ConversationParticipant>()
        };

        var convRepo = new Mock<IConversationRepository>();
        convRepo.Setup(r => r.GetByIdAsync(convId, It.IsAny<CancellationToken>())).ReturnsAsync(conv);
        var userRepo = new Mock<IUserRepository>();
        var currentUser = new Mock<ICurrentUserService>();
        userRepo.Setup(r => r.ResolveCurrentUserAsync(currentUser.Object, It.IsAny<CancellationToken>())).ReturnsAsync(outsider);
        var memberRepo = new Mock<ITenantMemberRepository>();
        memberRepo.Setup(r => r.GetMembersByUserAsync(outsiderId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = outsiderId, TenantId = tenantId, Tenant = tenant, Role = new Role { Key = "evaluator", Name = "Evaluator" } }
            });

        var handler = new DownloadChatAttachmentQueryHandler(
            convRepo.Object,
            userRepo.Object,
            memberRepo.Object,
            currentUser.Object,
            new Mock<IStoredFileRepository>().Object,
            new Mock<IStorageService>().Object,
            new Mock<IFileEncryptionService>().Object);

        var act = async () => await handler.Handle(new DownloadChatAttachmentQuery(convId, fileId), CancellationToken.None);
        await act.Should().ThrowAsync<UnauthorizedAccessException>();
    }

    [Fact]
    public async Task UploadAttachmentValidator_ShouldRejectUnsupportedExtensions()
    {
        var validator = new UploadChatAttachmentCommandValidator();
        using var ms = new MemoryStream(Encoding.UTF8.GetBytes("bad"));
        var res = await validator.ValidateAsync(
            new UploadChatAttachmentCommand(Guid.NewGuid(), ms, "script.exe", "application/octet-stream", ms.Length));

        res.IsValid.Should().BeFalse();
    }

    [Fact]
    public async Task DeleteAttachment_ShouldAllowUploaderRollback_AndDenyOtherParticipants()
    {
        var uploaderId = Guid.NewGuid();
        var otherOfficerId = Guid.NewGuid();
        var tenantId = Guid.NewGuid();
        var convId = Guid.NewGuid();
        var fileId = Guid.NewGuid();
        var tenant = new Tenant { Id = tenantId, Name = "Region VII", IsActive = true };
        var staffRole = new Role { Key = "evaluator", Name = "Evaluator" };

        var conv = new Conversation
        {
            Id = convId,
            TenantId = tenantId,
            Participants = new List<ConversationParticipant>
            {
                new() { ConversationId = convId, UserId = uploaderId, TenantId = tenantId, Role = ParticipantRole.Owner },
                new() { ConversationId = convId, UserId = otherOfficerId, TenantId = tenantId, Role = ParticipantRole.Member }
            }
        };

        var storedFile = new StoredFile
        {
            Id = fileId,
            FileName = "memo.pdf",
            ContentType = "application/pdf",
            FileSizeBytes = 128,
            StorageKey = $"chat/{convId}/{fileId}",
            Category = UploadChatAttachmentCommandHandler.BuildCategory(convId),
            TenantId = tenantId,
            UploadedByUserId = uploaderId.ToString()
        };

        var convRepo = new Mock<IConversationRepository>();
        convRepo.Setup(r => r.GetByIdAsync(convId, It.IsAny<CancellationToken>())).ReturnsAsync(conv);
        var storedFileRepo = new Mock<IStoredFileRepository>();
        storedFileRepo.Setup(r => r.GetByIdAsync(fileId, It.IsAny<CancellationToken>())).ReturnsAsync(storedFile);
        var storageSvc = new Mock<IStorageService>();
        var uow = new Mock<IUnitOfWork>();
        var currentUser = new Mock<ICurrentUserService>();
        var userRepo = new Mock<IUserRepository>();
        var memberRepo = new Mock<ITenantMemberRepository>();
        memberRepo.Setup(r => r.GetMembersByUserAsync(It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((Guid uid, CancellationToken _) => new List<TenantMember>
            {
                new() { Id = Guid.NewGuid(), UserId = uid, TenantId = tenantId, Tenant = tenant, Role = staffRole }
            });

        var handler = new DeleteChatAttachmentCommandHandler(
            convRepo.Object,
            userRepo.Object,
            memberRepo.Object,
            currentUser.Object,
            storedFileRepo.Object,
            storageSvc.Object,
            uow.Object);

        // Another participant cannot delete someone else's uploaded attachment
        userRepo.Setup(r => r.ResolveCurrentUserAsync(currentUser.Object, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new User { Id = otherOfficerId, IsSuperAdmin = false });
        var denyAct = async () => await handler.Handle(new DeleteChatAttachmentCommand(convId, fileId), CancellationToken.None);
        await denyAct.Should().ThrowAsync<UnauthorizedAccessException>();
        storageSvc.Verify(s => s.DeleteFileAsync(It.IsAny<string>(), It.IsAny<CancellationToken>()), Times.Never);

        // Original uploader rolling back their own uploaded attachment after failed chat submit -> allowed
        userRepo.Setup(r => r.ResolveCurrentUserAsync(currentUser.Object, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new User { Id = uploaderId, IsSuperAdmin = false });
        var deleted = await handler.Handle(new DeleteChatAttachmentCommand(convId, fileId), CancellationToken.None);
        deleted.Should().BeTrue();
        storageSvc.Verify(s => s.DeleteFileAsync(storedFile.StorageKey, It.IsAny<CancellationToken>()), Times.Once);
        storedFileRepo.Verify(r => r.Delete(storedFile), Times.Once);
        uow.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }
}
