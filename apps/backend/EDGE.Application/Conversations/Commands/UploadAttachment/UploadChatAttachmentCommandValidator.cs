using System;
using System.Collections.Generic;
using System.IO;
using FluentValidation;

namespace EDGE.Application.Conversations.Commands.UploadAttachment;

public class UploadChatAttachmentCommandValidator : AbstractValidator<UploadChatAttachmentCommand>
{
    public static readonly HashSet<string> AllowedExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".pdf",
        ".jpg",
        ".jpeg",
        ".png",
        ".webp",
        ".gif",
        ".doc",
        ".docx",
        ".xls",
        ".xlsx",
        ".ppt",
        ".pptx",
        ".txt",
        ".csv",
        ".zip"
    };

    public UploadChatAttachmentCommandValidator()
    {
        RuleFor(x => x.ConversationId)
            .NotEmpty().WithMessage("Conversation ID is required.");

        RuleFor(x => x.FileName)
            .NotEmpty().WithMessage("File name is required.")
            .MaximumLength(255).WithMessage("File name cannot exceed 255 characters.")
            .Must(HasAllowedExtension)
            .WithMessage("File type is not allowed for chat attachments. Allowed: PDF, images (JPG, PNG, WEBP, GIF), Office documents (DOC/DOCX, XLS/XLSX, PPT/PPTX), TXT, CSV, and ZIP.");

        RuleFor(x => x.FileSizeBytes)
            .GreaterThan(0).WithMessage("Attachment file cannot be empty.");
    }

    private static bool HasAllowedExtension(string? fileName)
    {
        if (string.IsNullOrWhiteSpace(fileName)) return false;
        var ext = Path.GetExtension(Path.GetFileName(fileName));
        return !string.IsNullOrWhiteSpace(ext) && AllowedExtensions.Contains(ext);
    }
}
