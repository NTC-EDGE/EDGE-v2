using System;
using System.IO;
using System.Linq;
using EDGE.Infrastructure.Printing.Services;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;

namespace EDGE.Infrastructure.Printing.Reports;

internal static class ReportLogoRenderHelper
{
    public static void RenderLogo(
        IContainer container,
        byte[]? configuredBytes,
        string defaultFilename,
        string placeholderLabel,
        string? customFilePath = null)
    {
        var bytes = ResolveLogoBytes(configuredBytes, defaultFilename, customFilePath);
        if (bytes != null && bytes.Length > 0)
        {
            container.AlignCenter().AlignMiddle().Image(bytes).FitArea();
            return;
        }

        container.Border(0.6f).BorderColor(Colors.Grey.Lighten1)
            .Background(Colors.Grey.Lighten4)
            .AlignCenter().AlignMiddle()
            .Padding(2)
            .Text(placeholderLabel)
            .FontSize(5.5f)
            .Bold()
            .FontColor(Colors.Grey.Darken1);
    }

    public static byte[]? ResolveLogoBytes(
        byte[]? configuredBytes,
        string defaultFilename,
        string? customFilePath = null)
    {
        if (configuredBytes != null && configuredBytes.Length > 0)
        {
            return configuredBytes;
        }

        if (!string.IsNullOrWhiteSpace(customFilePath) && File.Exists(customFilePath))
        {
            return File.ReadAllBytes(customFilePath);
        }

        var bundled = ReportLogoProvider.LoadBundledLogoBytes(defaultFilename);
        if (bundled.Length > 0)
        {
            return bundled;
        }

        return null;
    }
}
