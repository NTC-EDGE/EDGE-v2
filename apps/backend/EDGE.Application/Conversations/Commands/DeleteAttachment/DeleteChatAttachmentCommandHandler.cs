using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Conversations.Commands.UploadAttachment;

namespace EDGE.Application.Conversations.Commands.DeleteAttachment;

public class DeleteChatAttachmentCommandHandler : IRequestHandler<DeleteChatAttachmentCommand, bool>
{
    private readonly IConversationRepository _conversationRepository;
    private readonly IUserRepository _userRepository;
    private readonly ITenantMemberRepository _tenantMemberRepository;
    private readonly ICurrentUserService _currentUserService;
    private readonly IStoredFileRepository _storedFileRepository;
    private readonly IStorageService _storageService;
    private readonly IUnitOfWork _unitOfWork;

    public DeleteChatAttachmentCommandHandler(
        IConversationRepository conversationRepository,
        IUserRepository userRepository,
        ITenantMemberRepository tenantMemberRepository,
        ICurrentUserService currentUserService,
        IStoredFileRepository storedFileRepository,
        IStorageService storageService,
        IUnitOfWork unitOfWork)
    {
        _conversationRepository = conversationRepository;
        _userRepository = userRepository;
        _tenantMemberRepository = tenantMemberRepository;
        _currentUserService = currentUserService;
        _storedFileRepository = storedFileRepository;
        _storageService = storageService;
        _unitOfWork = unitOfWork;
    }

    public async Task<bool> Handle(DeleteChatAttachmentCommand request, CancellationToken cancellationToken)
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
            throw new UnauthorizedAccessException("You are not authorized to modify attachments in this conversation.");
        }

        var storedFile = await _storedFileRepository.GetByIdAsync(request.FileId, cancellationToken)
            ?? throw new KeyNotFoundException("Attachment file not found.");

        var expectedCategory = UploadChatAttachmentCommandHandler.BuildCategory(conversation.Id);
        if (!string.Equals(storedFile.Category, expectedCategory, StringComparison.OrdinalIgnoreCase))
        {
            throw new UnauthorizedAccessException("This attachment does not belong to the requested conversation.");
        }

        if (!currentUser.IsSuperAdmin &&
            !string.Equals(storedFile.UploadedByUserId, currentUser.Id.ToString(), StringComparison.OrdinalIgnoreCase))
        {
            throw new UnauthorizedAccessException("You can only remove attachments that you uploaded.");
        }

        await _storageService.DeleteFileAsync(storedFile.StorageKey, cancellationToken);
        _storedFileRepository.Delete(storedFile);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return true;
    }
}
