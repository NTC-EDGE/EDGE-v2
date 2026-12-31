using System;
using MediatR;
using EDGE.Application.Storage.Dtos;

namespace EDGE.Application.Conversations.Queries.DownloadAttachment;

public record DownloadChatAttachmentQuery(
    Guid ConversationId,
    Guid FileId
) : IRequest<FileDownloadDto>;
