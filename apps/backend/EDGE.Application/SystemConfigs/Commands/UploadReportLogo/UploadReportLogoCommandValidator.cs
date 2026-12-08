using System;
using FluentValidation;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Application.SystemConfigs.Commands.UploadReportLogo;

public sealed class UploadReportLogoCommandValidator : AbstractValidator<UploadReportLogoCommand>
{
    public const int MaxFileSizeBytes = 2 * 1024 * 1024; // 2 MB

    public UploadReportLogoCommandValidator()
    {
        RuleFor(x => x.Slot)
            .NotEmpty().WithMessage("Logo slot is required.")
            .Must(slot => ReportLogoSlots.TryParse(slot, out _))
            .WithMessage($"Logo slot must be '{ReportLogoSlots.LeftSealKey}' or '{ReportLogoSlots.AgencySealKey}'.");

        RuleFor(x => x.FileName)
            .NotEmpty().WithMessage("File name is required.")
            .MaximumLength(255).WithMessage("File name must not exceed 255 characters.");

        RuleFor(x => x.FileBytes)
            .NotNull().WithMessage("Logo image file is required.")
            .Must(bytes => bytes != null && bytes.Length > 0)
            .WithMessage("Logo image file cannot be empty.")
            .Must(bytes => bytes == null || bytes.Length <= MaxFileSizeBytes)
            .WithMessage("Logo image must not exceed 2 MB.")
            .Must(bytes => bytes == null || bytes.Length == 0 || HasSupportedImageSignature(bytes))
            .WithMessage("Unsupported image format. Please upload a valid PNG, JPEG, or WebP image.");
    }

    public static bool HasSupportedImageSignature(byte[] bytes)
    {
        if (bytes.Length < 12)
        {
            return false;
        }

        // PNG: 89 50 4E 47 0D 0A 1A 0A
        bool isPng =
            bytes[0] == 0x89 &&
            bytes[1] == 0x50 &&
            bytes[2] == 0x4E &&
            bytes[3] == 0x47 &&
            bytes[4] == 0x0D &&
            bytes[5] == 0x0A &&
            bytes[6] == 0x1A &&
            bytes[7] == 0x0A;

        if (isPng)
        {
            return true;
        }

        // JPEG: FF D8 FF
        bool isJpeg =
            bytes[0] == 0xFF &&
            bytes[1] == 0xD8 &&
            bytes[2] == 0xFF;

        if (isJpeg)
        {
            return true;
        }

        // WebP: RIFF .... WEBP
        bool isWebp =
            bytes[0] == 0x52 && // R
            bytes[1] == 0x49 && // I
            bytes[2] == 0x46 && // F
            bytes[3] == 0x46 && // F
            bytes[8] == 0x57 && // W
            bytes[9] == 0x45 && // E
            bytes[10] == 0x42 && // B
            bytes[11] == 0x50; // P

        return isWebp;
    }
}
