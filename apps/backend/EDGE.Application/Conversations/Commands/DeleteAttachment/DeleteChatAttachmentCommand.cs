using System;
using MediatR;

namespace EDGE.Application.Conversations.Commands.DeleteAttachment;

public record DeleteChatAttachmentCommand(
    Guid ConversationId,
    Guid FileId
) : IRequest<bool>;
