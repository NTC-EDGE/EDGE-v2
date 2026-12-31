using FluentValidation;

namespace EDGE.Application.Conversations.Commands.SendMessage;

public class SendMessageCommandValidator : AbstractValidator<SendMessageCommand>
{
    public const int MaxAttachmentsPerMessage = 5;

    public SendMessageCommandValidator()
    {
        RuleFor(x => x.ConversationId)
            .NotEmpty().WithMessage("Conversation ID is required.");

        RuleFor(x => x.Content)
            .NotEmpty().When(x => x.Attachments == null || x.Attachments.Count == 0)
            .WithMessage("Message content or attachment is required.");

        RuleFor(x => x.Attachments)
            .Must(a => a == null || a.Count <= MaxAttachmentsPerMessage)
            .WithMessage($"A maximum of {MaxAttachmentsPerMessage} attachments can be sent per message.");

        RuleForEach(x => x.Attachments).ChildRules(att =>
        {
            att.RuleFor(a => a.FileName)
                .NotEmpty().WithMessage("Attachment file name is required.")
                .MaximumLength(255).WithMessage("Attachment file name cannot exceed 255 characters.");

            att.RuleFor(a => a.MimeType)
                .NotEmpty().WithMessage("Attachment MIME type is required.");

            att.RuleFor(a => a.FileSizeBytes)
                .GreaterThan(0).WithMessage("Attachment file size must be greater than zero.");

            att.RuleFor(a => a.StoragePath)
                .NotEmpty().WithMessage("Attachment storage path is required.");
        });
    }
}
