using FluentValidation;

namespace EDGE.Application.Conversations.Commands.DeleteAttachment;

public class DeleteChatAttachmentCommandValidator : AbstractValidator<DeleteChatAttachmentCommand>
{
    public DeleteChatAttachmentCommandValidator()
    {
        RuleFor(x => x.ConversationId)
            .NotEmpty().WithMessage("Conversation ID is required.");

        RuleFor(x => x.FileId)
            .NotEmpty().WithMessage("Attachment file ID is required.");
    }
}
