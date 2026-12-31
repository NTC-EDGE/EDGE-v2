using System;
using System.IO;
using MediatR;
using EDGE.Application.Conversations.DTOs;

namespace EDGE.Application.Conversations.Commands.UploadAttachment;

public record UploadChatAttachmentCommand(
    Guid ConversationId,
    Stream FileStream,
    string FileName,
    string ContentType,
    long FileSizeBytes
) : IRequest<MessageAttachmentDto>;
