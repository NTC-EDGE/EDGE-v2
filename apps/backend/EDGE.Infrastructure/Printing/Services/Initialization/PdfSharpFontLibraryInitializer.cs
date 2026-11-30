using System;
using System.IO;
using System.Threading;
using Microsoft.Extensions.Logging;
using QuestPDF.Drawing;

namespace EDGE.Infrastructure.Printing.Services.Initialization;

/// <summary>
/// Registers the cross-platform PdfSharp <see cref="CrossPlatformPdfFontResolver"/> and ensures
/// QuestPDF has registered fallback TrueType fonts on Linux containers at application startup.
/// </summary>
public class PdfSharpFontLibraryInitializer : IPdfLibraryInitializer
{
    private readonly ILogger<PdfSharpFontLibraryInitializer>? _logger;
    private int _initializedState = 0;

    public bool IsInitialized => _initializedState == 1;

    public PdfSharpFontLibraryInitializer(ILogger<PdfSharpFontLibraryInitializer>? logger = null)
    {
        _logger = logger;
    }

    public void Initialize()
    {
        if (Interlocked.CompareExchange(ref _initializedState, 1, 0) != 0)
        {
            return;
        }

        try
        {
            var resolver = CrossPlatformPdfFontResolver.EnsureRegistered();
            var regularBytes = resolver.GetFont(CrossPlatformPdfFontResolver.FaceRegular);
            var boldBytes = resolver.GetFont(CrossPlatformPdfFontResolver.FaceBold);
            var italicBytes = resolver.GetFont(CrossPlatformPdfFontResolver.FaceItalic);
            var boldItalicBytes = resolver.GetFont(CrossPlatformPdfFontResolver.FaceBoldItalic);

            var regularSource = resolver.DescribeResolvedSource(CrossPlatformPdfFontResolver.FaceRegular);
            if (regularBytes != null && regularBytes.Length > 0)
            {
                _logger?.LogInformation(
                    "Initialized cross-platform PdfSharp font resolver. Primary sans-serif font source: {FontSource} ({Bytes} bytes).",
                    regularSource,
                    regularBytes.Length);
            }
            else
            {
                _logger?.LogError(
                    "CrossPlatformPdfFontResolver could not locate any TrueType font files. PDF text overlays may fail on Linux.");
            }

            // Register resolved TrueType fonts with QuestPDF as well so QuestPDF reports
            // never fail on minimal Linux containers without Windows system fonts.
            RegisterQuestPdfFont(regularBytes);
            RegisterQuestPdfFont(boldBytes);
            RegisterQuestPdfFont(italicBytes);
            RegisterQuestPdfFont(boldItalicBytes);
        }
        catch (Exception ex)
        {
            _logger?.LogError(ex, "Failed to initialize cross-platform PDF font resolver.");
        }
    }

    private static void RegisterQuestPdfFont(byte[]? fontBytes)
    {
        if (fontBytes == null || fontBytes.Length == 0)
        {
            return;
        }

        try
        {
            using var stream = new MemoryStream(fontBytes, writable: false);
            FontManager.RegisterFont(stream);
        }
        catch
        {
            // Ignore duplicate or already-registered font streams
        }
    }
}
