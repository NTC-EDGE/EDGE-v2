using System;
using System.Collections.Generic;
using System.Linq;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Services.Renderers;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace EDGE.Infrastructure.Printing.Services;

public class PdfFieldRenderer
{
    private readonly List<IFieldTypeRenderer> _renderers;
    private readonly ILogger<PdfFieldRenderer>? _logger;

    [ActivatorUtilitiesConstructor]
    public PdfFieldRenderer(ILogger<PdfFieldRenderer>? logger = null)
    {
        _logger = logger;
        _renderers = new List<IFieldTypeRenderer>
        {
            new TextFieldRenderer(),
            new CheckboxFieldRenderer(),
            new ImageFieldRenderer()
        };
    }

    public PdfFieldRenderer(IEnumerable<IFieldTypeRenderer> renderers, ILogger<PdfFieldRenderer>? logger = null)
    {
        _logger = logger;
        _renderers = renderers.ToList();
    }

    public void RenderOverlays(PdfRenderingContext context, IReadOnlyList<FieldOverlay> overlays)
    {
        if (overlays == null || overlays.Count == 0)
            return;

        if (context == null)
            throw new NullReferenceException("PdfRenderingContext cannot be null.");

        var sortedOverlays = overlays.OrderBy(o => o.ZIndex).ToList();
        int failedCount = 0;

        foreach (var overlay in sortedOverlays)
        {
            if (overlay == null || overlay.Field == null) continue;
            try
            {
                var renderer = _renderers.FirstOrDefault(r => r.CanRender(overlay));
                renderer?.Render(context, overlay);

                PdfOverlayDebugRenderer.RenderFieldDebug(context, overlay);
            }
            catch (Exception ex)
            {
                failedCount++;
                // Log the failure so missing fonts or malformed overlays never fail silently in production
                if (failedCount <= 5)
                {
                    _logger?.LogError(
                        ex,
                        "Failed to render PDF overlay '{FieldName}' ({OverlayType}).",
                        overlay.Field.Name,
                        overlay.GetType().Name);
                }
            }
        }

        if (failedCount > 0)
        {
            _logger?.LogWarning(
                "Completed PDF overlay pass with {FailedCount} failed overlay(s) out of {TotalCount}.",
                failedCount,
                sortedOverlays.Count);
        }
    }
}
