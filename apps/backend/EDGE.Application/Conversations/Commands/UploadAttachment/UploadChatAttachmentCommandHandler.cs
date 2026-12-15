using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Conversations.DTOs;
using EDGE.Domain.Entities;

namespace EDGE.Application.Conversations.Commands.UploadAttachment;

public class UploadChatAttachmentCommandHandler : IRequestHandler<UploadChatAttachmentCommand, MessageAttachmentDto>
{
    private readonly IConversationRepository _conversationRepository;
    private readonly IUserRepository _userRepository;
    private readonly ITenantMemberRepository _tenantMemberRepository;
    private readonly ITenantRepository _tenantRepository;
    private readonly ICurrentUserService _currentUserService;
    private readonly IStorageService _storageService;
    private readonly IFileEncryptionService _encryptionService;
    private readonly IStoredFileRepository _storedFileRepository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ISystemConfigRepository? _systemConfigRepository;

    public UploadChatAttachmentCommandHandler(
        IConversationRepository conversationRepository,
        IUserRepository userRepository,
        ITenantMemberRepository tenantMemberRepository,
        ITenantRepository tenantRepository,
        ICurrentUserService currentUserService,
        IStorageService storageService,
        IFileEncryptionService encryptionService,
        IStoredFileRepository storedFileRepository,
        IUnitOfWork unitOfWork,
        ISystemConfigRepository? systemConfigRepository = null)
    {
        _conversationRepository = conversationRepository;
        _userRepository = userRepository;
        _tenantMemberRepository = tenantMemberRepository;
        _tenantRepository = tenantRepository;
        _currentUserService = currentUserService;
        _storageService = storageService;
        _encryptionService = encryptionService;
        _storedFileRepository = storedFileRepository;
        _unitOfWork = unitOfWork;
        _systemConfigRepository = systemConfigRepository;
    }

    public static string BuildCategory(Guid conversationId) => $"chat_attachment:{conversationId}";

    public async Task<MessageAttachmentDto> Handle(UploadChatAttachmentCommand request, CancellationToken cancellationToken)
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
            throw new UnauthorizedAccessException("You are not a participant in this conversation.");
        }

        if (request.FileStream == null || (request.FileStream.CanSeek && request.FileStream.Length == 0))
        {
            throw new InvalidOperationException("Attachment file cannot be empty.");
        }

        long maxUploadSizeMb = 25;
        if (_systemConfigRepository != null)
        {
            var maxUploadCfg = await _systemConfigRepository.GetByKeyAsync("MAX_UPLOAD_SIZE_MB", cancellationToken);
            if (maxUploadCfg != null && long.TryParse(maxUploadCfg.Value?.Trim(), out var parsedMaxMb) && parsedMaxMb > 0)
            {
                maxUploadSizeMb = parsedMaxMb;
            }
        }

        var effectiveSizeBytes = request.FileSizeBytes > 0
            ? request.FileSizeBytes
            : (request.FileStream.CanSeek ? request.FileStream.Length : 0);

        if (effectiveSizeBytes > maxUploadSizeMb * 1024L * 1024L)
        {
            throw new InvalidOperationException($"Attachment exceeds the maximum allowed limit of {maxUploadSizeMb} MB.");
        }

        var sanitizedFileName = Path.GetFileName(request.FileName);
        var fileExtension = Path.GetExtension(sanitizedFileName)?.ToLowerInvariant() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(fileExtension) || !UploadChatAttachmentCommandValidator.AllowedExtensions.Contains(fileExtension))
        {
            throw new InvalidOperationException($"File type '{fileExtension}' is not allowed for chat attachments.");
        }

        var callerEligibleMembership = TenantParticipantPolicyHelper.SelectPrimaryEligibleMembership(
            callerMemberships,
            conversation.TenantId);

        var resolvedTenantId = conversation.TenantId.HasValue && conversation.TenantId.Value != Guid.Empty
            ? conversation.TenantId.Value
            : callerEligibleMembership?.TenantId ?? Guid.Empty;

        if (resolvedTenantId == Guid.Empty)
        {
            var allTenants = await _tenantRepository.GetAllAsync(cancellationToken);
            resolvedTenantId = allTenants.FirstOrDefault(t => t.IsActive)?.Id
                ?? allTenants.FirstOrDefault()?.Id
                ?? Guid.Empty;
        }

        var contentType = string.IsNullOrWhiteSpace(request.ContentType)
            ? "application/octet-stream"
            : request.ContentType.Trim();

        var encryptedResult = await _encryptionService.EncryptStreamAsync(request.FileStream, cancellationToken);

        var storedFile = new StoredFile
        {
            FileName = sanitizedFileName,
            ContentType = contentType,
            FileSizeBytes = effectiveSizeBytes,
            Category = BuildCategory(conversation.Id),
            EncryptionIv = Convert.ToBase64String(encryptedResult.Iv),
            EncryptionTag = Convert.ToBase64String(encryptedResult.Tag),
            TenantId = resolvedTenantId,
            UploadedByUserId = currentUser.Id.ToString()
        };

        storedFile.StorageKey = $"chat/{conversation.Id}/{storedFile.Id}";

        await _storageService.UploadFileAsync(
            storedFile.StorageKey,
            encryptedResult.EncryptedStream,
            contentType,
            cancellationToken);

        try
        {
            await _storedFileRepository.AddAsync(storedFile, cancellationToken);
            await _unitOfWork.SaveChangesAsync(cancellationToken);
        }
        catch
        {
            // Roll back R2 object if persisting metadata to database fails
            try
            {
                await _storageService.DeleteFileAsync(storedFile.StorageKey, cancellationToken);
            }
            catch
            {
                // Best-effort cleanup; rethrow original DB failure
            }
            throw;
        }

        var storagePath = $"/api/v2/chat/conversations/{conversation.Id}/attachments/{storedFile.Id}";

        return new MessageAttachmentDto
        {
            Id = storedFile.Id,
            FileName = storedFile.FileName,
            FileExtension = fileExtension,
            MimeType = storedFile.ContentType,
            FileSizeBytes = storedFile.FileSizeBytes,
            StoragePath = storagePath
        };
    }
}
