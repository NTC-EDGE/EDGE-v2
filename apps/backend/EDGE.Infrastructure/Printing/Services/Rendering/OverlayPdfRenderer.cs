using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Services.Initialization;
using Microsoft.Extensions.Logging;
using PdfSharp.Drawing;
using PdfSharp.Pdf;
using PdfSharp.Pdf.IO;

namespace EDGE.Infrastructure.Printing.Services.Rendering;

public class OverlayPdfRenderer : IPdfRenderer
{
    private readonly PdfFieldRenderer _fieldRenderer;
    private readonly ILogger<OverlayPdfRenderer>? _logger;

    public RenderingStrategy Strategy => RenderingStrategy.Overlay;
    public string Name => "PDFSharp Overlay";

    public OverlayPdfRenderer(
        PdfFieldRenderer? fieldRenderer = null,
        ILogger<OverlayPdfRenderer>? logger = null)
    {
        _fieldRenderer = fieldRenderer ?? new PdfFieldRenderer();
        _logger = logger;
    }

    public Task<Stream> RenderAsync(
        Stream template,
        IReadOnlyCollection<FieldOverlay> overlays,
        PdfRenderOptions? options = null,
        CancellationToken cancellationToken = default)
    {
        if (template == null)
            throw new ArgumentNullException(nameof(template));

        options ??= new PdfRenderOptions();
        var debugOptions = options.DebugOptions ?? new OverlayDebugOptions { Enabled = false };

        byte[] templateBytes;
        if (template is MemoryStream ms && ms.CanSeek)
        {
            templateBytes = ms.ToArray();
        }
        else
        {
            if (template.CanSeek)
            {
                template.Position = 0;
            }
            using var copy = new MemoryStream();
            template.CopyTo(copy);
            templateBytes = copy.ToArray();
        }

        // Primary path: zero-OS-font iText7 coordinate overlay engine (works identically on minimal Linux Docker,
        // flattens interactive AcroForm widget layers on official NTC PDFs, and isolates CTM graphics state).
        try
        {
            using var itextInput = new MemoryStream(templateBytes, writable: false);
            var renderedBytes = ITextOverlayFieldDrawer.RenderOverlays(itextInput, overlays, debugOptions, _logger);
            return Task.FromResult<Stream>(new MemoryStream(renderedBytes));
        }
        catch (Exception ex)
        {
            _logger?.LogWarning(ex, "iText7 overlay rendering failed; falling back to PdfSharp overlay renderer.");
        }

        // Fallback path: PdfSharp 6 overlay renderer backed by CrossPlatformPdfFontResolver
        CrossPlatformPdfFontResolver.EnsureRegistered();

        using var pdfSharpInput = new MemoryStream(templateBytes, writable: false);
        using var document = PdfReader.Open(pdfSharpInput, PdfDocumentOpenMode.Modify);

        if (document.Pages.Count > 0)
        {
            var page = document.Pages[0];
            using var gfx = XGraphics.FromPdfPage(page);
            var context = new PdfRenderingContext(gfx, debugOptions);

            if (debugOptions.Enabled)
            {
                PdfOverlayDebugRenderer.RenderGrid(gfx, page.Width.Point, page.Height.Point, debugOptions);
            }

            if (overlays != null && overlays.Count > 0)
            {
                _fieldRenderer.RenderOverlays(context, overlays.ToList());
            }
        }

        var outputStream = new MemoryStream();
        document.Save(outputStream, false);
        outputStream.Position = 0;

        return Task.FromResult<Stream>(outputStream);
    }
}
