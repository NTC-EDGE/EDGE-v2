using System;
using System.Collections.Generic;
using System.Globalization;
using EDGE.Infrastructure.Printing.Models;

namespace EDGE.Infrastructure.Printing.Services;

/// <summary>
/// Shared overlay helpers for stamping optional raster e-signatures above printed signatory names
/// and rendering consistent, culture-invariant Official Receipt (OR) boxes across all 12 OR-bearing NTC forms.
/// </summary>
internal static class OverlaySignatureHelper
{
    public static void AddSignatureAboveField(
        List<FieldOverlay> items,
        PdfField nameField,
        byte[]? signatureBytes,
        double signatureHeight = 16.0,
        double gapAboveBaseline = 8.0)
    {
        if (signatureBytes == null || signatureBytes.Length < 8)
        {
            return;
        }

        double sigWidth = Math.Clamp((nameField.Width ?? 120.0) * 0.72, 68.0, 165.0);
        double centerX = nameField.Anchor is PdfAnchor.Center or PdfAnchor.BaselineCenter
            ? nameField.X
            : nameField.X + ((nameField.Width ?? sigWidth) / 2.0);

        double sigLeft = Math.Max(8.0, centerX - (sigWidth / 2.0));
        double sigTop = Math.Max(8.0, nameField.Y - gapAboveBaseline - signatureHeight);

        var sigField = new PdfField(
            $"{nameField.Name}.SignatureImage",
            X: sigLeft,
            Y: sigTop,
            Width: sigWidth,
            Height: signatureHeight,
            Anchor: PdfAnchor.TopLeft);

        items.Add(new ImageFieldOverlay(sigField, signatureBytes, ZIndex: 2, ScaleMode: ImageScaleMode.FitCentered, Padding: 0.5));
    }

    public static void AddPaymentOverlays(
        List<FieldOverlay> items,
        Payment? payment,
        PdfField orNoField,
        PdfField orDateMonthDayField,
        PdfField orDateYearField,
        PdfField amountField,
        PdfField collectingOfficerField)
    {
        if (payment == null)
        {
            return;
        }

        if (!string.IsNullOrWhiteSpace(payment.OrNo))
        {
            items.Add(new TextFieldOverlay(orNoField, payment.OrNo));
        }

        if (payment.OrDate != default)
        {
            items.Add(new TextFieldOverlay(orDateMonthDayField, payment.OrDate.ToString("MM/dd", CultureInfo.InvariantCulture)));
            items.Add(new TextFieldOverlay(orDateYearField, payment.OrDate.ToString("yy", CultureInfo.InvariantCulture)));
        }

        if (payment.Amount > 0)
        {
            items.Add(new TextFieldOverlay(amountField, string.Format(CultureInfo.InvariantCulture, "PHP {0:N2}", payment.Amount)));
        }

        if (!string.IsNullOrWhiteSpace(payment.CollectingOfficer))
        {
            items.Add(new TextFieldOverlay(collectingOfficerField, payment.CollectingOfficer));
        }

        AddSignatureAboveField(items, collectingOfficerField, payment.CollectingOfficerSignatureBytes, signatureHeight: 14.0, gapAboveBaseline: 7.0);
    }
}
