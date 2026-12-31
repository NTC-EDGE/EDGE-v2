using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Conversations.Commands.UploadAttachment;
using EDGE.Application.Storage.Dtos;

namespace EDGE.Application.Conversations.Queries.DownloadAttachment;

public class DownloadChatAttachmentQueryHandler : IRequestHandler<DownloadChatAttachmentQuery, FileDownloadDto>
{
    private readonly IConversationRepository _conversationRepository;
    private readonly IUserRepository _userRepository;
    private readonly ITenantMemberRepository _tenantMemberRepository;
    private readonly ICurrentUserService _currentUserService;
    private readonly IStoredFileRepository _storedFileRepository;
    private readonly IStorageService _storageService;
    private readonly IFileEncryptionService _encryptionService;

    public DownloadChatAttachmentQueryHandler(
        IConversationRepository conversationRepository,
        IUserRepository userRepository,
        ITenantMemberRepository tenantMemberRepository,
        ICurrentUserService currentUserService,
        IStoredFileRepository storedFileRepository,
        IStorageService storageService,
        IFileEncryptionService encryptionService)
    {
        _conversationRepository = conversationRepository;
        _userRepository = userRepository;
        _tenantMemberRepository = tenantMemberRepository;
        _currentUserService = currentUserService;
        _storedFileRepository = storedFileRepository;
        _storageService = storageService;
        _encryptionService = encryptionService;
    }

    public async Task<FileDownloadDto> Handle(DownloadChatAttachmentQuery request, CancellationToken cancellationToken)
    {
        var currentUser = await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken)
            ?? throw new UnauthorizedAccessException("User not authenticated.");

        var callerMemberships = await _tenantMemberRepository.GetMembersByUserAsync(currentUser.Id, cancellationToken);
        if (!TenantParticipantPolicyHelper.IsEligibleInternalOfficer(currentUser, callerMemberships))
        {
            throw new UnauthorizedAccessException(TenantParticipantPolicyHelper.OfficerAccessRequiredMessage);
        }

        var conversation = await _conversationRepository.GetByIdAsync(request.ConversationId, cancellationToken)
            ?? throw new KeyNotFoundException("Conversation not found.");

        var isParticipant = conversation.Participants.Any(p => p.UserId == currentUser.Id && !p.HasLeft);
        var isCreator = conversation.CreatedBy == currentUser.Id.ToString();
        if (!isParticipant && !isCreator && !currentUser.IsSuperAdmin)
        {
            throw new UnauthorizedAccessException("You are not authorized to access attachments in this conversation.");
        }

        var storedFile = await _storedFileRepository.GetByIdAsync(request.FileId, cancellationToken)
            ?? throw new KeyNotFoundException("Attachment file not found.");

        var expectedCategory = UploadChatAttachmentCommandHandler.BuildCategory(conversation.Id);
        if (!string.Equals(storedFile.Category, expectedCategory, StringComparison.OrdinalIgnoreCase))
        {
            throw new UnauthorizedAccessException("This attachment does not belong to the requested conversation.");
        }

        var cipherStream = await _storageService.DownloadFileAsync(storedFile.StorageKey, cancellationToken);
        var iv = Convert.FromBase64String(storedFile.EncryptionIv);
        var tag = Convert.FromBase64String(storedFile.EncryptionTag);
        var decryptedStream = await _encryptionService.DecryptStreamAsync(cipherStream, iv, tag, cancellationToken);

        return new FileDownloadDto(
            decryptedStream,
            storedFile.FileName,
            storedFile.ContentType,
            storedFile.FileSizeBytes);
    }
}
