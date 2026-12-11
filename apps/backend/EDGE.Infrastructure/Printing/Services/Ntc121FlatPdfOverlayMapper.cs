using System.Collections.Generic;
using System.Linq;
using EDGE.Infrastructure.Printing.Models;
using EDGE.Infrastructure.Printing.Services.Fields;

namespace EDGE.Infrastructure.Printing.Services;

/// <summary>
/// Declarative field overlay mapper for NTC Form 1-21 (Application for Duplicate of Permit/License/Certificate).
/// </summary>
public static class Ntc121FlatPdfOverlayMapper
{
    public static IReadOnlyList<FieldOverlay> MapToFieldOverlays(Ntc121Application app)
    {
        var items = new List<FieldOverlay>();

        // 1. Applicant Details (ntc-1-21.pdf Rev 01 has a single full-name Applicant row)
        var p = app.ApplicantPerson;
        var fullName = string.Join(" ", new[] { p.FirstName, p.MiddleName, p.LastName }
            .Where(s => !string.IsNullOrWhiteSpace(s))).Trim();
        if (string.IsNullOrWhiteSpace(fullName)) fullName = app.Declaration.SignatoryName;
        if (!string.IsNullOrWhiteSpace(fullName))
        {
            items.Add(new TextFieldOverlay(Ntc121Fields.Applicant.FullName, fullName));
        }

        items.Add(new TextFieldOverlay(Ntc121Fields.Applicant.UnitRoomBldgNo, p.Address.UnitRoomBldgNo));
        items.Add(new TextFieldOverlay(Ntc121Fields.Applicant.Street, p.Address.Street));

        items.Add(new TextFieldOverlay(Ntc121Fields.Applicant.Barangay, p.Address.Barangay));
        items.Add(new TextFieldOverlay(Ntc121Fields.Applicant.CityMunicipality, p.Address.CityMunicipality));

        items.Add(new TextFieldOverlay(Ntc121Fields.Applicant.Province, p.Address.Province));
        items.Add(new TextFieldOverlay(Ntc121Fields.Applicant.ZipCode, p.Address.ZipCode));

        items.Add(new TextFieldOverlay(Ntc121Fields.Applicant.ContactNumber, p.ContactNumber));
        items.Add(new TextFieldOverlay(Ntc121Fields.Applicant.Email, p.Email));

        // 2. Permit / License / Certificate Details (row sits above Circumstances on bundled ntc-1-21.pdf)
        var certDisplay = !string.IsNullOrWhiteSpace(app.PermitLicenseCertNo) && !string.IsNullOrWhiteSpace(app.PermitLicenseCertType)
            ? $"{app.PermitLicenseCertNo} ({app.PermitLicenseCertType})"
            : (!string.IsNullOrWhiteSpace(app.PermitLicenseCertNo) ? app.PermitLicenseCertNo : app.PermitLicenseCertType);
        if (!string.IsNullOrWhiteSpace(certDisplay))
        {
            items.Add(new TextFieldOverlay(Ntc121Fields.PermitLicenseCert.Number, certDisplay));
        }
        if (app.PermitLicenseCertValidity != default)
        {
            items.Add(new TextFieldOverlay(Ntc121Fields.PermitLicenseCert.Validity, app.PermitLicenseCertValidity.ToString("MM/dd/yy")));
        }

        // 3. Circumstances of Loss / Mutilation (5-row wrapped area)
        if (!string.IsNullOrWhiteSpace(app.CircumstancesOfLossMutilation))
        {
            items.Add(new TextFieldOverlay(Ntc121Fields.CircumstancesOfLossMutilation, app.CircumstancesOfLossMutilation));
        }

        // 4. Declaration & Signature
        if (!string.IsNullOrWhiteSpace(app.Declaration.SignatoryName))
        {
            items.Add(new TextFieldOverlay(Ntc121Fields.Declaration.SignatoryName, app.Declaration.SignatoryName));
            OverlaySignatureHelper.AddSignatureAboveField(items, Ntc121Fields.Declaration.SignatoryName, app.Declaration.SignatureBytes);
        }
        if (app.Declaration.DateAccomplished != default)
        {
            items.Add(new TextFieldOverlay(Ntc121Fields.Declaration.DateAccomplished, app.Declaration.DateAccomplished.ToString("MM/dd/yyyy")));
        }

        // 5. Official Receipt Box
        OverlaySignatureHelper.AddPaymentOverlays(
            items,
            app.Payment,
            Ntc121Fields.Payment.OrNo,
            Ntc121Fields.Payment.OrDateMonthDay,
            Ntc121Fields.Payment.OrDateYear,
            Ntc121Fields.Payment.Amount,
            Ntc121Fields.Payment.CollectingOfficer);

        return items;
    }
}
