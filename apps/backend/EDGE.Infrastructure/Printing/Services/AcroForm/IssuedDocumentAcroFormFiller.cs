using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using EDGE.Application.Common.Interfaces;
using EDGE.Infrastructure.Printing.Models;
using iText.Barcodes;
using iText.Forms;
using iText.Forms.Fields;
using iText.Kernel.Colors;
using iText.Kernel.Font;
using iText.Kernel.Pdf;
using iText.Kernel.Pdf.Canvas;
using iText.Kernel.Pdf.Canvas.Parser;
using iText.Kernel.Pdf.Canvas.Parser.Filter;
using iText.Kernel.Pdf.Canvas.Parser.Listener;
using iText.IO.Font.Constants;
using iText.IO.Image;
using iText.Layout;
using iText.Layout.Element;
using iText.Layout.Properties;
using SkiaSharp;

namespace EDGE.Infrastructure.Printing.Services.AcroForm;

/// <summary>
/// Fills official NTC statutory document PDF templates (Exam Admission Slip, Accreditation,
/// Radio Operator Certificates, Amateur Licenses, WDN/SRD/RFID Registration Certificates,
/// TVRO Certificates, Certificate of Exemption) directly preserving authentic Republic of the Philippines
/// seals, NTC emblems, security borders, and official accountable typography.
/// </summary>
public static class IssuedDocumentAcroFormFiller
{
    public static byte[] Fill(
        byte[] templateBytes,
        IssuedDocumentModel model,
        string? verificationPortalBaseUrl = null,
        ReportLogoBundle? logos = null)
    {
        if (templateBytes == null || templateBytes.Length == 0)
        {
            throw new ArgumentException("Template bytes cannot be null or empty.", nameof(templateBytes));
        }

        model ??= new IssuedDocumentModel();
        var safeDocType = model.DocumentType ?? string.Empty;

        using var inStream = new MemoryStream(templateBytes);
        using var outStream = new MemoryStream();

        using (var reader = new PdfReader(inStream))
        using (var writer = new PdfWriter(outStream))
        using (var pdfDoc = new PdfDocument(reader, writer))
        {
            var form = PdfAcroForm.GetAcroForm(pdfDoc, true);
            if (form != null)
            {
                var fontCache = new AcroFormFontCache();
                void Set(string name, string? val) => SetField(form, name, val, fontCache);

                // 1. Licensee / Grantee / Examinee Information
                var displayName = !string.IsNullOrWhiteSpace(model.CompanyName) &&
                                  (safeDocType.Equals("Accreditation", StringComparison.OrdinalIgnoreCase) ||
                                   safeDocType.Equals("Permit", StringComparison.OrdinalIgnoreCase))
                    ? model.CompanyName
                    : model.LicenseeName;

                Set("ApplicantName", displayName);
                Set("ApplicantName.", displayName);
                Set("CompanyName", model.CompanyName ?? displayName);
                Set("AuthorizedRepresentative", model.AuthorizedRepresentative ?? model.LicenseeName);
                Set("ApplicantAddress", model.Address);
                Set("StationLocation", model.StationLocation ?? model.LocationOrServiceArea ?? model.Address);
                Set("Location", model.StationLocation ?? model.LocationOrServiceArea ?? model.Address);
                Set("ServiceArea", model.ServiceArea ?? model.LocationOrServiceArea ?? model.Address);
                Set("ContactNumber", model.ContactNumber);
                Set("FaxNumber", model.FaxNumber);

                // 2. Control, Registration, License, Certificate, and Permit Numbers
                var regNo = model.RegistrationNumber ?? model.LicenseNumber ?? model.FormNumber ?? model.ReferenceNumber;
                var permitNo = model.PermitNumber ?? model.LicenseNumber ?? model.FormNumber ?? model.ReferenceNumber;
                var licNo = model.LicenseNumber ?? model.FormNumber ?? model.RegistrationNumber ?? model.ReferenceNumber;
                Set("RegistrationNumber", regNo);
                Set("PermitNumber", permitNo);
                Set("LicenseNumber", licNo);
                Set("LicencesNumber", licNo);
                Set("CertificateNumber", regNo);
                Set("Number", licNo);
                Set("BSDNumber", model.BSDNumber ?? regNo);
                Set("PCC", model.CallSign ?? permitNo);

                // 3. Dates & Validity
                var isAdmissionSlip = string.Equals(model.DocumentType, "Admission Slip", StringComparison.OrdinalIgnoreCase);
                var dateStr = model.IssueDate.ToString("MM/dd/yyyy");
                var dateLongStr = model.IssueDate.ToString("MMMM dd, yyyy");
                Set("DateCreated", dateStr);
                Set("DateCreated.", dateStr);
                Set("CreatedAt", dateStr);
                Set("DateIssued", dateStr);
                Set("Date", isAdmissionSlip ? (model.OrDate ?? dateStr) : dateStr);
                Set("PlaceCreated", model.PlaceCreated ?? model.RegionalOffice);

                var expiryStr = model.ExpiryDate?.ToString("MM/dd/yyyy") ?? model.ValidityPeriod ?? string.Empty;
                var expiryLongStr = model.ExpiryDate?.ToString("MMMM dd, yyyy") ?? model.ValidityPeriod ?? "THREE (3) YEARS";
                Set("ValidUntil", expiryStr);
                Set("ValidityUntil", expiryStr);
                Set("Validity", expiryLongStr);
                Set("ValidityPeriod", model.ValidityPeriod ?? expiryLongStr);
                Set("ValidityDays", model.ValidityDays);
                Set("NoOfYears", model.NoOfYears);
                Set("Effectivity", !string.IsNullOrWhiteSpace(expiryStr) ? $"{dateStr} - {expiryStr}" : dateStr);
                Set("DateFrom", dateStr);
                Set("DateTo", expiryStr);
                Set("ValidFrom", dateStr);
                Set("ValidTo", expiryStr);

                // 4. Station & Call Sign Classifications
                Set("CallSign", model.CallSign);
                Set("Class", model.StationClass ?? model.Category);
                Set("StationClass", model.StationClass ?? model.Category);
                Set("ClassOfStation", model.StationClass ?? model.Category);
                Set("Category", model.Category ?? model.StationClass);
                Set("NatureOfService", model.NatureOfService ?? model.ServiceCategory);
                Set("HoursOfOperation", model.HoursOfOperation);
                Set("ToOperate", model.ServiceName ?? model.StationClass);
                Set("ApplicationStatus", model.ApplicationStatusLabel);
                Set("Status", model.ApplicationStatusLabel);

                // 5. Equipment & Radio Technical Specifications (Licenses, Certificates, Permits, WDN/SRD/RFID)
                var equipmentSummary = model.MakeTypeModel ?? model.EquipmentDetails;
                var freqSummary = model.FrequencyRange ?? model.FrequencyBand;
                Set("MakeTypeModel", equipmentSummary);
                Set("Equipment", equipmentSummary);
                Set("ParticularsOfEquipment", equipmentSummary);
                Set("PARTICULARS OF EQUIPMENT", equipmentSummary);
                Set("ParticularsOfEquipment2", model.OtherEquipment);
                Set("SerialNumber", model.SerialNumber);
                Set("Quantity", model.Quantity ?? "1");
                Set("NumberOfUnits", model.NumberOfUnits ?? model.Quantity ?? "1");
                Set("OtherEquipment", model.OtherEquipment ?? model.FrequencyBand);
                Set("AuthorizedEquipment", model.AuthorizedEquipment ?? equipmentSummary);
                Set("FrequencyRange", freqSummary);
                Set("Frequency", freqSummary);
                Set("Frequencies", freqSummary);
                Set("FREQUENCY BANDS ONASSIGNED FREQUENCIES", freqSummary);
                Set("Range", freqSummary);
                Set("PowerOutput", model.PowerOutput);
                Set("Power", model.PowerOutput);
                Set("POWER", model.PowerOutput);
                Set("Bandwidth", model.Bandwidth);
                Set("TypeOfEmission", model.EmissionType);
                Set("ClassOfEmission", model.EmissionType);
                Set("TypeEmmission", model.EmissionType);
                Set("CLASS OFEMISSION", model.EmissionType);
                Set("ParticularsOfAntenna", model.ParticularsOfAntenna);
                Set("Latitude", model.Latitude);
                Set("Longitude", model.Longitude);

                // 5B. Transport / Storage / Maritime / Aviation / VAS Specifics
                Set("Origin", model.Origin);
                Set("Destination", model.Destination);
                Set("ReasonForMovement", model.ReasonForMovement);
                Set("SourceOfEquipment", model.SourceOfEquipment);
                Set("AddressOfSource", model.AddressOfSource);
                Set("PermitToPurchaseNumber", model.PermitToPurchaseNumber);
                Set("PlaceOfStorage", model.PlaceOfStorage);
                Set("IntendedUseOfEquipment", model.IntendedUseOfEquipment);
                Set("EquipmentIntendedUse", model.IntendedUseOfEquipment);
                Set("ShipName", model.ShipName);
                Set("ShipType", model.ShipType);
                Set("RegistrationMark", model.RegistrationMark);
                Set("TypeOfAircraft", model.TypeOfAircraft);
                Set("OwnerOfAircraft", model.OwnerOfAircraft);
                Set("ValueAddedServices", model.ValueAddedServices);

                // 6. TVRO / CATV Specific Parameters (including legacy generic field names in Service-17/18 templates)
                Set("Diameter", model.Diameter);
                Set("Polarization", model.Polarization);
                Set("AzimuthAndAngleOfElevation", model.AzimuthAndAngleOfElevation);
                Set("TypeModelDish", model.TypeModelDish ?? model.MakeTypeModel);
                Set("LNALNBMakeTypeModel", model.LNALNBMakeTypeModel ?? model.MakeTypeModel);
                Set("LNALNBRange", model.LNALNBRange ?? model.FrequencyRange);
                Set("LNALNBSerialNumber", model.LNALNBSerialNumber ?? model.SerialNumber);
                Set("LNA/LNBSerialNumber", model.LNALNBSerialNumber ?? model.SerialNumber);
                Set("Satellite", model.Satellite);
                Set("RecieverMakeTypeModel", model.ReceiverMakeTypeModel ?? model.MakeTypeModel);
                Set("RecieverRange", model.ReceiverRange ?? model.FrequencyRange);
                Set("RecieverSerialNumber", model.ReceiverSerialNumber ?? model.SerialNumber);
                Set("RecieveFrequency", model.ReceiveFrequency ?? freqSummary);
                Set("Text Field4", model.StationLocation ?? model.LocationOrServiceArea ?? model.Address);
                Set("Text Field17", model.ReceiveFrequency ?? freqSummary);

                // 7. Examination Details (Service 1 Admission Slip & Service 2 ROC)
                Set("Exam", model.Exam ?? model.ServiceName);
                Set("ExamDate", model.ExamDate ?? dateStr);
                Set("ExamTime", model.ExamTime ?? "08:00 AM");
                Set("ExamVenue", model.ExamVenue ?? "NTC Regional Office / Examination Hall");
                Set("ExamRating", model.ExamRating);
                Set("Rating", model.ExamRating);
                Set("Elements", model.ExamElements ?? "Elements 1, 2, 3, 4");
                Set("Others", model.Others);

                // 8. Personal Details (ROC, Amateur)
                Set("Citizenship", model.Citizenship ?? "Filipino");
                Set("BirthDate", model.BirthDate);
                Set("Sex", model.Sex);
                Set("Height", model.Height);
                Set("Weight", model.Weight);

                // 9. Signatories & Regional Office
                var region = !string.IsNullOrWhiteSpace(model.RegionalOffice) ? model.RegionalOffice : string.Empty;
                var director = !string.IsNullOrWhiteSpace(model.SignatoryName) ? model.SignatoryName : "REGIONAL DIRECTOR";
                Set("Director", director);
                Set("Director.", director);
                Set("directorX", director);

                var commissionerFieldNames = FindMatchingFieldNames(
                    form,
                    key => (key.Contains("commissioner", StringComparison.OrdinalIgnoreCase) ||
                            key.Contains("commisioner", StringComparison.OrdinalIgnoreCase)) &&
                           !key.Contains("title", StringComparison.OrdinalIgnoreCase) &&
                           !key.Contains("position", StringComparison.OrdinalIgnoreCase) &&
                           !key.Contains("designation", StringComparison.OrdinalIgnoreCase) &&
                           !key.Contains("signature", StringComparison.OrdinalIgnoreCase),
                    includeButtons: false);
                var commissionerTitleFieldNames = FindMatchingFieldNames(
                    form,
                    key => (key.Contains("commissioner", StringComparison.OrdinalIgnoreCase) ||
                            key.Contains("commisioner", StringComparison.OrdinalIgnoreCase)) &&
                           (key.Contains("title", StringComparison.OrdinalIgnoreCase) ||
                            key.Contains("position", StringComparison.OrdinalIgnoreCase) ||
                            key.Contains("designation", StringComparison.OrdinalIgnoreCase)),
                    includeButtons: false);

                var commissionerName = !string.IsNullOrWhiteSpace(model.CommissionerName)
                    ? model.CommissionerName.Trim()
                    : null;
                if (!string.IsNullOrWhiteSpace(commissionerName))
                {
                    foreach (var commField in commissionerFieldNames)
                    {
                        Set(commField, commissionerName);
                    }
                    Set("Commissioner", commissionerName);
                    Set("Commissioner.", commissionerName);
                    Set("CommissionerName", commissionerName);
                }
                else
                {
                    // Clear any baked-in placeholder default value (e.g. "COMMISSIONER") inside the AcroForm field
                    foreach (var commField in commissionerFieldNames
                        .Concat(new[] { "Commissioner", "Commissioner.", "CommissionerName" })
                        .Distinct(StringComparer.OrdinalIgnoreCase))
                    {
                        var field = form.GetField(commField);
                        if (field != null && !string.IsNullOrWhiteSpace(field.GetValueAsString()))
                        {
                            field.SetValue(string.Empty);
                        }
                    }
                }

                var hasCommissionerTitleField = commissionerTitleFieldNames.Count > 0;
                if (hasCommissionerTitleField && !string.IsNullOrWhiteSpace(model.CommissionerTitle))
                {
                    foreach (var commTitleField in commissionerTitleFieldNames)
                    {
                        Set(commTitleField, model.CommissionerTitle);
                    }
                }

                var hasDirectorTitleField = form.GetField("DirectorPosition") != null
                    || form.GetField("DirectorTitle") != null
                    || form.GetField("SignatoryTitle") != null
                    || form.GetField("Designation") != null;
                if (hasDirectorTitleField && !string.IsNullOrWhiteSpace(model.SignatoryTitle))
                {
                    Set("DirectorPosition", model.SignatoryTitle);
                    Set("DirectorTitle", model.SignatoryTitle);
                    Set("SignatoryTitle", model.SignatoryTitle);
                    Set("Designation", model.SignatoryTitle);
                }

                var (dirNamePage, dirNameRect) = ExtractWidgetLocation(pdfDoc, form, "Director", "Director.", "directorX");
                var (commNamePage, commNameRect) = ExtractWidgetLocation(
                    pdfDoc,
                    form,
                    commissionerFieldNames.Concat(new[] { "Commissioner", "Commissioner.", "CommissionerName" }).Distinct(StringComparer.OrdinalIgnoreCase).ToArray());
                var (regionPage, regionRect) = ExtractWidgetLocation(pdfDoc, form, "Region", "Region.");

                // Detect templates (such as Service-1-Admission-Slip.pdf) where the Region field sits directly
                // beneath the Director name line. Combine SignatoryTitle + Region into that single field so
                // the designation never over-stamps on top of the Regional Office text.
                var signatoryTitlePlacedInRegionField = false;
                var effectiveRegionValue = region;
                if (!hasDirectorTitleField &&
                    !string.IsNullOrWhiteSpace(model.SignatoryTitle) &&
                    dirNameRect != null &&
                    regionRect != null &&
                    ReferenceEquals(dirNamePage, regionPage) &&
                    IsDirectlyBelow(dirNameRect, regionRect))
                {
                    var trimmedTitle = model.SignatoryTitle.Trim();
                    effectiveRegionValue = !string.IsNullOrWhiteSpace(region) &&
                                           !region.Contains(trimmedTitle, StringComparison.OrdinalIgnoreCase)
                        ? $"{trimmedTitle}, {region.Trim()}"
                        : (!string.IsNullOrWhiteSpace(region) ? region.Trim() : trimmedTitle);
                    signatoryTitlePlacedInRegionField = true;
                }

                Set("Region", effectiveRegionValue);
                Set("Region.", effectiveRegionValue);

                var evaluator = !string.IsNullOrWhiteSpace(model.EvaluatorName) ? model.EvaluatorName : (model.OriginalEvaluatorName ?? "Licensing Officer");
                Set("Evaluator", evaluator);
                Set("EvaluatorLabel", model.EvaluatorLabel ?? "Evaluated and Certified By:");
                Set("ProcessByEvaluation", model.ProcessByEvaluation ?? evaluator);

                // 10. Service Notes & Remarks (supports rich bold/italic/underline/color markup via PdfRichTextRenderer)
                var effectiveNotesText = !string.IsNullOrWhiteSpace(model.Notes) ? model.Notes : model.Remarks;
                var noteFieldNames = FindMatchingFieldNames(
                    form,
                    key => (key.Contains("note", StringComparison.OrdinalIgnoreCase) ||
                            key.Contains("remark", StringComparison.OrdinalIgnoreCase)) &&
                           !key.Contains("label", StringComparison.OrdinalIgnoreCase),
                    includeButtons: false)
                    .Concat(new[] { "Notes", "Note", "Remarks" })
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .ToList();

                var richNoteTargets = new List<(PdfPage Page, iText.Kernel.Geom.Rectangle Rect, string Text)>();
                if (!string.IsNullOrWhiteSpace(effectiveNotesText) &&
                    EDGE.Infrastructure.Printing.Helpers.SoaRichTextParser.HasRichMarkup(effectiveNotesText))
                {
                    foreach (var noteFieldName in noteFieldNames)
                    {
                        var (notePage, noteRect) = ExtractWidgetLocation(pdfDoc, form, noteFieldName);
                        if (notePage != null && noteRect != null)
                        {
                            SignatoryImageHelper.ExtractRectAndRemovePlaceholder(form, noteFieldName);
                            richNoteTargets.Add((notePage, noteRect, effectiveNotesText));
                        }
                    }

                    if (richNoteTargets.Count == 0)
                    {
                        var plainFallback = EDGE.Infrastructure.Printing.Helpers.SoaRichTextParser.StripFormatting(effectiveNotesText);
                        foreach (var noteFieldName in noteFieldNames)
                        {
                            Set(noteFieldName, plainFallback);
                        }
                    }
                }
                else
                {
                    foreach (var noteFieldName in noteFieldNames)
                    {
                        Set(noteFieldName, effectiveNotesText);
                    }
                }

                // 11. Official Receipt Cross-Reference
                var amountVal = model.OrAmount ?? (model.AmountPaid.HasValue ? model.AmountPaid.Value.ToString("N2") : string.Empty);
                var totalFeeVal = model.OrAmount ?? (model.AmountPaid.HasValue ? $"PHP {model.AmountPaid.Value:N2}" : string.Empty);
                Set("ORNumber", model.OfficialReceiptNumber);
                Set("ORAmount", amountVal);
                Set("TotalFee", totalFeeVal);
                Set("ORDate", model.OrDate ?? dateStr);
                Set("ORBy", model.OrBy ?? "Special Collecting Officer");

                // 12. Extract coordinates for QR Code, 1x1 Photo, and optional e-Signatures before flattening button widgets
                var (qrPage, qrRect) = ExtractWidgetLocation(pdfDoc, form, "QRCode");
                var (photoPage, photoRect) = ExtractWidgetLocation(pdfDoc, form, "ApplicantPhoto", "Photo", "Picture");
                var (dirSigPage, dirSigRect) = ExtractWidgetLocation(pdfDoc, form, "DirectorSignature", "Signature", "Director_Signature", "RDSignature", "Signature1");
                var (commSigPage, commSigRect) = ExtractWidgetLocation(pdfDoc, form, "CommissionerSignature", "CommissionerSignature.", "Commissioner_Signature");
                var (evalSigPage, evalSigRect) = ExtractWidgetLocation(pdfDoc, form, "EvaluatorSignature", "Evaluator_Signature");
                var (_, evalNameRect) = ExtractWidgetLocation(pdfDoc, form, "Evaluator", "ProcessByEvaluation");

                if (dirSigRect == null && dirNameRect != null)
                {
                    (dirSigPage, dirSigRect) = FindSignaturePushButtonNear(pdfDoc, form, dirNamePage, dirNameRect);
                }
                if (commSigRect == null && commNameRect != null)
                {
                    (commSigPage, commSigRect) = FindSignaturePushButtonNear(pdfDoc, form, commNamePage, commNameRect);
                }

                // Snapshot bounding rects of all populated non-Director / non-Commissioner fields before flattening
                // so signatory title stamps never over-stamp another filled AcroForm field.
                var occupiedFieldRects = CollectOccupiedFieldRectangles(pdfDoc, form, dirNamePage, "Director", "Director.", "directorX");
                var occupiedCommFieldRects = commNameRect != null
                    ? CollectOccupiedFieldRectangles(
                        pdfDoc,
                        form,
                        commNamePage,
                        commissionerFieldNames.Concat(new[] { "Commissioner", "Commissioner.", "CommissionerName" }).Distinct(StringComparer.OrdinalIgnoreCase).ToArray())
                    : new List<iText.Kernel.Geom.Rectangle>();

                // Remove button placeholder widgets (including any generic push-button image placeholders)
                // so FlattenFields does not paint opaque boxes or broken-picture icons onto the PDF.
                RemoveButtonPlaceholders(form, "QRCode", "ApplicantPhoto", "Photo", "Picture", "DirectorSignature", "EvaluatorSignature", "CommissionerSignature", "CommissionerSignature.", "Signature");
                SignatoryImageHelper.RemoveAllPushButtonPlaceholders(form);

                // Flatten all form fields to bake values into the statutory template
                form.FlattenFields();

                // 12B. Over-stamp custom header logos (e.g., Bagong Pilipinas replacing PH Seal) when configured
                if (PdfHeaderLogoOverStamper.HasAnyCustomLogo(logos))
                {
                    var exclusions = new List<iText.Kernel.Geom.Rectangle>();
                    if (qrRect != null) exclusions.Add(qrRect);
                    if (photoRect != null) exclusions.Add(photoRect);
                    if (string.Equals(model.DocumentType, "Admission Slip", StringComparison.OrdinalIgnoreCase))
                    {
                        exclusions.Add(new iText.Kernel.Geom.Rectangle(697.998f, 471.851f, 107.687f, 102.519f));
                        exclusions.Add(new iText.Kernel.Geom.Rectangle(43.328f, 473.966f, 104.606f, 100.988f));
                    }
                    PdfHeaderLogoOverStamper.ApplyToPdfDocument(pdfDoc, logos, exclusions);
                }

                // 13. Stamp Vector QR Code on top layer after flattening
                StampQrCode(pdfDoc, qrPage, qrRect, model, verificationPortalBaseUrl);

                // 14. Stamp Applicant 1" x 1" Photo (or clean 1x1 frame) on top layer after flattening
                StampApplicantPhoto(pdfDoc, photoPage, photoRect, model);

                // 15. Stamp Commissioner, Regional Director & Evaluator e-Signatures cleanly above printed names when configured
                if (commSigRect != null && SignatoryImageHelper.IsSupportedRasterImage(model.CommissionerSignatureBytes))
                {
                    var safeCommSigRect = SignatoryImageHelper.ComputeSignatureRectAboveName(commSigRect, commNameRect);
                    SignatoryImageHelper.StampSignatureCentered(pdfDoc, commSigPage, safeCommSigRect, model.CommissionerSignatureBytes);
                }
                if (dirSigRect != null && SignatoryImageHelper.IsSupportedRasterImage(model.SignatorySignatureBytes))
                {
                    var safeDirSigRect = SignatoryImageHelper.ComputeSignatureRectAboveName(dirSigRect, dirNameRect);
                    SignatoryImageHelper.StampSignatureCentered(pdfDoc, dirSigPage, safeDirSigRect, model.SignatorySignatureBytes);
                }
                if (evalSigRect != null && SignatoryImageHelper.IsSupportedRasterImage(model.EvaluatorSignatureBytes))
                {
                    var safeEvalSigRect = SignatoryImageHelper.ComputeSignatureRectAboveName(evalSigRect, evalNameRect);
                    SignatoryImageHelper.StampSignatureCentered(pdfDoc, evalSigPage, safeEvalSigRect, model.EvaluatorSignatureBytes);
                }

                // 16. Stamp Signatory Official Title / Designation directly beneath the signatory name line
                //     on issued document templates that do not have a dedicated title AcroForm field
                //     and did not already place the title cleanly in the Region field below Director.
                if (!hasDirectorTitleField &&
                    !signatoryTitlePlacedInRegionField &&
                    dirNameRect != null &&
                    !string.IsNullOrWhiteSpace(model.SignatoryTitle))
                {
                    int dirPageNumber = pdfDoc.GetPageNumber(dirNamePage);
                    StampSignatoryTitleBelowName(
                        pdfDoc,
                        dirNamePage,
                        dirPageNumber,
                        templateBytes,
                        dirNameRect,
                        occupiedFieldRects,
                        model.SignatoryTitle.Trim(),
                        isCommissioner: false);
                }

                // 16B. Stamp customized Commissioner Official Title / Designation below the Commissioner name line
                //      when customized away from the pre-printed "Commissioner" caption.
                if (!hasCommissionerTitleField &&
                    commNameRect != null &&
                    !string.IsNullOrWhiteSpace(model.CommissionerTitle) &&
                    !string.Equals(model.CommissionerTitle.Trim(), "Commissioner", StringComparison.OrdinalIgnoreCase))
                {
                    int commPageNumber = pdfDoc.GetPageNumber(commNamePage);
                    StampSignatoryTitleBelowName(
                        pdfDoc,
                        commNamePage,
                        commPageNumber,
                        templateBytes,
                        commNameRect,
                        occupiedCommFieldRects,
                        model.CommissionerTitle.Trim(),
                        isCommissioner: true);
                }
                // 16C. Render rich-text Service Notes (bold, italic, underline, colored text) onto extracted note fields
                foreach (var target in richNoteTargets)
                {
                    var noteCanvas = new PdfCanvas(target.Page);
                    PdfRichTextRenderer.DrawRichText(noteCanvas, target.Rect, target.Text, maxFontSize: 8.5f, minFontSize: 5.0f);
                }
            }
        }

        return outStream.ToArray();
    }

    private static List<string> FindMatchingFieldNames(
        PdfAcroForm form,
        Func<string, bool> predicate,
        bool includeButtons)
    {
        var matches = new List<string>();
        var allFields = form.GetAllFormFields();
        if (allFields == null) return matches;

        foreach (var kvp in allFields)
        {
            if (!includeButtons && kvp.Value is PdfButtonFormField) continue;
            if (predicate(kvp.Key))
            {
                matches.Add(kvp.Key);
            }
        }

        return matches;
    }

    private static void StampSignatoryTitleBelowName(
        PdfDocument pdfDoc,
        PdfPage page,
        int pageNumber,
        byte[] templateBytes,
        iText.Kernel.Geom.Rectangle nameRect,
        IReadOnlyList<iText.Kernel.Geom.Rectangle> occupiedFieldRects,
        string officialTitle,
        bool isCommissioner)
    {
        try
        {
            var normalized = AcroFormTextFitHelper.NormalizeForPdfText(officialTitle);
            if (string.IsNullOrWhiteSpace(normalized)) return;

            var pageSize = page.GetPageSize();
            const float titleBandHeight = 12f;
            float bandX = Math.Max(12f, nameRect.GetX());
            float bandWidth = Math.Min(pageSize.GetWidth() - bandX - 12f, Math.Max(nameRect.GetWidth(), 140f));

            // Probe right beneath the signatory name field using a read-only reader over the original template bytes
            // so we see only pre-printed static template captions (never newly flattened form values).
            float candidateY = nameRect.GetY() - titleBandHeight - 1.5f;
            bool needsMask = false;

            using (var probeStream = new MemoryStream(templateBytes))
            using (var probeReader = new PdfReader(probeStream))
            using (var probeDoc = new PdfDocument(probeReader))
            {
                var probePage = pageNumber >= 1 && pageNumber <= probeDoc.GetNumberOfPages()
                    ? probeDoc.GetPage(pageNumber)
                    : probeDoc.GetFirstPage();

                for (int attempt = 0; attempt < 2; attempt++)
                {
                    if (candidateY < 8f)
                    {
                        return;
                    }

                    var probeRect = new iText.Kernel.Geom.Rectangle(bandX, candidateY - 1f, bandWidth, titleBandHeight + 2f);
                    if (IntersectsAny(probeRect, occupiedFieldRects))
                    {
                        // Never stamp over another populated AcroForm field
                        return;
                    }
                    var regionFilter = new TextRegionEventFilter(probeRect);
                    var listener = new FilteredTextEventListener(new LocationTextExtractionStrategy(), regionFilter);
                    var existingText = (PdfTextExtractor.GetTextFromPage(probePage, listener) ?? string.Empty).Trim();

                    if (string.IsNullOrWhiteSpace(existingText))
                    {
                        break;
                    }

                    // Pure underline/rule characters (e.g. "___________") -> move slightly below the signature line
                    var strippedNonRule = System.Text.RegularExpressions.Regex.Replace(existingText, @"[\s_\-\u2013\u2014\.]+", string.Empty);
                    if (strippedNonRule.Length == 0)
                    {
                        if (attempt == 0)
                        {
                            candidateY -= 8.5f;
                            continue;
                        }
                        break;
                    }

                    var lower = existingText.ToLowerInvariant();
                    bool isGenericSignatoryLabel = isCommissioner
                        ? (lower.Equals("commissioner") || lower.Equals("ntc commissioner")) &&
                          !lower.Contains("by authority")
                        : lower.Contains("regional director") ||
                          lower.Equals("director") ||
                          lower.Contains("authorized signatory") ||
                          lower.Contains("signatory");

                    if (isGenericSignatoryLabel)
                    {
                        needsMask = true;
                        break;
                    }

                    // Preserve unrelated pre-printed captions (e.g., "APPROVED/DISAPPROVED" or "By Authority of the commissioner:")
                    return;
                }
            }

            if (candidateY < 8f)
            {
                return;
            }

            var targetRect = new iText.Kernel.Geom.Rectangle(bandX, candidateY, bandWidth, titleBandHeight);
            var font = PdfFontFactory.CreateFont(StandardFonts.HELVETICA);
            float usableWidth = Math.Max(40f, targetRect.GetWidth() - 6f);
            float fontSize = 8.5f;
            while (fontSize > 5.5f && font.GetWidth(normalized, fontSize) > usableWidth)
            {
                fontSize -= 0.4f;
            }

            float textWidth = font.GetWidth(normalized, fontSize);
            float centerX = nameRect.GetX() + (nameRect.GetWidth() / 2f);
            float textX = Math.Max(12f, Math.Min(pageSize.GetWidth() - textWidth - 12f, centerX - (textWidth / 2f)));
            float baselineY = targetRect.GetY() + Math.Max(1.5f, (targetRect.GetHeight() - fontSize) / 2f);

            var canvas = new PdfCanvas(page.NewContentStreamAfter(), page.GetResources(), pdfDoc);
            canvas.SaveState();
            if (needsMask)
            {
                // Slightly widen the white mask horizontally while clamping strictly below the signatory name line
                // so pre-printed generic titles never peek out or collide with the new designation.
                float maskX = Math.Max(10f, targetRect.GetX() - 4f);
                float maskW = Math.Min(pageSize.GetWidth() - maskX - 10f, targetRect.GetWidth() + 8f);
                float maskTop = Math.Min(targetRect.GetTop() + 1.5f, nameRect.GetY() - 0.5f);
                float maskY = Math.Max(4f, targetRect.GetY() - 1f);
                float maskH = Math.Max(targetRect.GetHeight(), maskTop - maskY);
                canvas.SetFillColor(ColorConstants.WHITE);
                canvas.Rectangle(new iText.Kernel.Geom.Rectangle(maskX, maskY, maskW, maskH));
                canvas.Fill();
            }

            canvas.BeginText();
            canvas.SetFontAndSize(font, fontSize);
            canvas.SetFillColor(new DeviceRgb(30, 41, 59));
            canvas.MoveText(textX, baselineY);
            canvas.ShowText(normalized);
            canvas.EndText();
            canvas.RestoreState();
        }
        catch
        {
            // Never fail issued document PDF generation if optional signatory title stamp fails
        }
    }

    private static void SetField(PdfAcroForm form, string fieldName, string? value, AcroFormFontCache fontCache)
    {
        var sanitized = IssuedDocumentPrintMapper.SanitizeScalarText(value);
        if (string.IsNullOrWhiteSpace(sanitized)) return;

        AcroFormTextFitHelper.SetFieldFitted(form, fieldName, sanitized, fontCache);
    }

    private static (PdfPage Page, iText.Kernel.Geom.Rectangle? Rect) ExtractWidgetLocation(
        PdfDocument pdfDoc,
        PdfAcroForm form,
        params string[] fieldNames)
    {
        PdfPage fallbackPage = pdfDoc.GetPage(1);
        foreach (var name in fieldNames)
        {
            var field = form.GetField(name);
            if (field == null) continue;

            var widgets = field.GetWidgets();
            if (widgets != null && widgets.Count > 0)
            {
                var widget = widgets[0];
                var page = widget.GetPage() ?? fallbackPage;
                var rect = widget.GetRectangle()?.ToRectangle();
                if (rect != null && rect.GetWidth() > 5 && rect.GetHeight() > 5)
                {
                    return (page, rect);
                }
            }
        }

        return (fallbackPage, null);
    }

    private static void RemoveButtonPlaceholders(PdfAcroForm form, params string[] fieldNames)
    {
        foreach (var name in fieldNames)
        {
            try
            {
                if (form.GetField(name) != null)
                {
                    form.RemoveField(name);
                }
            }
            catch
            {
                // Ignore if field cannot be removed
            }
        }
    }

    private static (PdfPage Page, iText.Kernel.Geom.Rectangle? Rect) FindSignaturePushButtonNear(
        PdfDocument pdfDoc,
        PdfAcroForm form,
        PdfPage targetPage,
        iText.Kernel.Geom.Rectangle anchorRect)
    {
        var allFields = form.GetAllFormFields();
        if (allFields == null) return (targetPage, null);

        foreach (var kvp in allFields)
        {
            if (kvp.Value is not PdfButtonFormField btn || !btn.IsPushButton())
            {
                continue;
            }

            var widgets = btn.GetWidgets();
            if (widgets == null || widgets.Count == 0) continue;

            var widget = widgets[0];
            var page = widget.GetPage() ?? pdfDoc.GetPage(1);
            if (!ReferenceEquals(page, targetPage)) continue;

            var rect = widget.GetRectangle()?.ToRectangle();
            if (rect == null || rect.GetWidth() <= 5 || rect.GetHeight() <= 5) continue;

            // Signature button sits directly above or slightly overlapping the Director name line
            var horizOverlap = Math.Min(anchorRect.GetRight(), rect.GetRight()) - Math.Max(anchorRect.GetLeft(), rect.GetLeft());
            var verticalGap = rect.GetBottom() - anchorRect.GetTop();
            if (horizOverlap > 10f && verticalGap >= -12f && verticalGap <= 60f)
            {
                return (page, rect);
            }
        }

        return (targetPage, null);
    }

    private static List<iText.Kernel.Geom.Rectangle> CollectOccupiedFieldRectangles(
        PdfDocument pdfDoc,
        PdfAcroForm form,
        PdfPage targetPage,
        params string[] excludedNames)
    {
        var list = new List<iText.Kernel.Geom.Rectangle>();
        var excluded = new HashSet<string>(excludedNames, StringComparer.OrdinalIgnoreCase);
        var allFields = form.GetAllFormFields();
        if (allFields == null) return list;

        foreach (var kvp in allFields)
        {
            if (excluded.Contains(kvp.Key)) continue;
            if (kvp.Value is PdfButtonFormField) continue;

            var val = kvp.Value?.GetValueAsString();
            if (string.IsNullOrWhiteSpace(val)) continue;

            var widgets = kvp.Value?.GetWidgets();
            if (widgets == null) continue;
            foreach (var widget in widgets)
            {
                var page = widget.GetPage() ?? pdfDoc.GetPage(1);
                if (!ReferenceEquals(page, targetPage)) continue;

                var rect = widget.GetRectangle()?.ToRectangle();
                if (rect != null && rect.GetWidth() > 2f && rect.GetHeight() > 2f)
                {
                    list.Add(rect);
                }
            }
        }

        return list;
    }

    private static bool IsDirectlyBelow(iText.Kernel.Geom.Rectangle upper, iText.Kernel.Geom.Rectangle lower)
    {
        var horizOverlap = Math.Min(upper.GetRight(), lower.GetRight()) - Math.Max(upper.GetLeft(), lower.GetLeft());
        if (horizOverlap <= 10f)
        {
            return false;
        }

        var gap = upper.GetBottom() - lower.GetTop();
        return lower.GetBottom() < upper.GetBottom() && gap >= -6f && gap <= 26f;
    }

    private static bool IntersectsAny(
        iText.Kernel.Geom.Rectangle candidate,
        IReadOnlyList<iText.Kernel.Geom.Rectangle> occupied)
    {
        for (int i = 0; i < occupied.Count; i++)
        {
            var r = occupied[i];
            var horizOverlap = Math.Min(candidate.GetRight(), r.GetRight()) - Math.Max(candidate.GetLeft(), r.GetLeft());
            var vertOverlap = Math.Min(candidate.GetTop(), r.GetTop()) - Math.Max(candidate.GetBottom(), r.GetBottom());
            if (horizOverlap > 2f && vertOverlap > 2f)
            {
                return true;
            }
        }

        return false;
    }

    private static void StampQrCode(
        PdfDocument pdfDoc,
        PdfPage page,
        iText.Kernel.Geom.Rectangle? rect,
        IssuedDocumentModel model,
        string? verificationPortalBaseUrl = null)
    {
        if (rect == null && string.Equals(model.DocumentType, "Admission Slip", StringComparison.OrdinalIgnoreCase))
        {
            // Standard Service-1-Admission-Slip.pdf top-right header QR box coordinates
            rect = new iText.Kernel.Geom.Rectangle(697.998f, 471.851f, 107.687f, 102.519f);
        }

        if (rect == null)
        {
            // Fallback QR placement for templates lacking a QRCode AcroForm widget (e.g., Service-19-TVRO-Certificate-of-Registration.pdf)
            var pageSize = page.GetPageSize();
            const float fallbackSize = 72f;
            var fallbackX = Math.Max(24f, pageSize.GetWidth() - fallbackSize - 36f);
            const float fallbackY = 44f;
            rect = new iText.Kernel.Geom.Rectangle(fallbackX, fallbackY, fallbackSize, fallbackSize);
        }

        var rawCode = !string.IsNullOrWhiteSpace(model.QrVerificationCode)
            ? model.QrVerificationCode.Trim()
            : $"NTC-VERIFY-{model.FormNumber ?? model.LicenseNumber ?? model.ReferenceNumber ?? "OFFICIAL"}";

        var qrPayload = QrCodeRenderHelper.BuildPayload(rawCode, verificationPortalBaseUrl);
        QrCodeRenderHelper.StampQrOnPdfPage(pdfDoc, page, rect, qrPayload);
    }

    private static void StampApplicantPhoto(
        PdfDocument pdfDoc,
        PdfPage page,
        iText.Kernel.Geom.Rectangle? rect,
        IssuedDocumentModel model)
    {
        if (rect == null && string.Equals(model.DocumentType, "Admission Slip", StringComparison.OrdinalIgnoreCase))
        {
            // Standard Service-1-Admission-Slip.pdf top-left header 1x1 Photo box coordinates
            rect = new iText.Kernel.Geom.Rectangle(43.328f, 473.966f, 104.606f, 100.988f);
        }

        if (rect == null || rect.GetWidth() <= 5 || rect.GetHeight() <= 5) return;

        try
        {
            var canvas = new PdfCanvas(page.NewContentStreamAfter(), page.GetResources(), pdfDoc);
            canvas.SaveState();

            // Clean white background + border frame for the 1x1 photo box
            canvas.SetFillColor(ColorConstants.WHITE);
            canvas.SetStrokeColor(new DeviceRgb(148, 163, 184));
            canvas.SetLineWidth(0.75f);
            canvas.Rectangle(rect);
            canvas.FillStroke();

            bool imageDrawn = false;
            if (model.ApplicantPhotoBytes != null && model.ApplicantPhotoBytes.Length > 0)
            {
                try
                {
                    var imageData = CreateImageDataWithFallback(model.ApplicantPhotoBytes);
                    if (imageData != null)
                    {
                        const float pad = 1.5f;
                        var innerRect = new iText.Kernel.Geom.Rectangle(
                            rect.GetX() + pad,
                            rect.GetY() + pad,
                            Math.Max(10f, rect.GetWidth() - (pad * 2f)),
                            Math.Max(10f, rect.GetHeight() - (pad * 2f)));

                        canvas.AddImageFittedIntoRectangle(imageData, innerRect, false);
                        imageDrawn = true;
                    }
                }
                catch
                {
                    imageDrawn = false;
                }
            }

            if (!imageDrawn)
            {
                // Draw a clean 1" x 1" ID Picture frame with silhouette and label when no photo bytes are uploaded yet
                float cx = rect.GetX() + (rect.GetWidth() / 2f);
                float cy = rect.GetY() + (rect.GetHeight() / 2f);
                float headRadius = Math.Min(rect.GetWidth(), rect.GetHeight()) * 0.14f;

                canvas.SetStrokeColor(new DeviceRgb(148, 163, 184));
                canvas.SetFillColor(new DeviceRgb(241, 245, 249));
                canvas.SetLineWidth(1.0f);

                // Head circle
                canvas.Circle(cx, cy + (headRadius * 0.9f), headRadius);
                canvas.FillStroke();

                // Shoulders / bust rounded shape
                float bustW = headRadius * 3.1f;
                float bustH = headRadius * 1.6f;
                canvas.RoundRectangle(cx - (bustW / 2f), cy - (headRadius * 1.45f), bustW, bustH, headRadius * 0.65f);
                canvas.FillStroke();

                // "1x1 ID PHOTO" label at bottom of the box
                var font = PdfFontFactory.CreateFont(StandardFonts.HELVETICA_BOLD);
                string label = "1x1 ID PHOTO";
                float fontSize = 7.5f;
                float textWidth = font.GetWidth(label, fontSize);
                canvas.BeginText();
                canvas.SetFontAndSize(font, fontSize);
                canvas.SetFillColor(new DeviceRgb(100, 116, 139));
                canvas.MoveText(cx - (textWidth / 2f), rect.GetY() + 8f);
                canvas.ShowText(label);
                canvas.EndText();
            }

            canvas.RestoreState();
        }
        catch
        {
            // Graceful fallback
        }
    }

    private static ImageData? CreateImageDataWithFallback(byte[] rawBytes)
    {
        try
        {
            return ImageDataFactory.Create(rawBytes);
        }
        catch
        {
            // Fallback for WebP or other formats not natively supported by iText ImageDataFactory
            try
            {
                using var bitmap = SKBitmap.Decode(rawBytes);
                if (bitmap != null)
                {
                    using var image = SKImage.FromBitmap(bitmap);
                    using var encoded = image.Encode(SKEncodedImageFormat.Png, 100);
                    if (encoded != null)
                    {
                        return ImageDataFactory.Create(encoded.ToArray());
                    }
                }
            }
            catch
            {
                // Ignore if SkiaSharp also cannot decode
            }
            return null;
        }
    }
}
