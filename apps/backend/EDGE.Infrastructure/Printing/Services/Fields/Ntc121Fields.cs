using EDGE.Infrastructure.Printing.Models;

namespace EDGE.Infrastructure.Printing.Services.Fields;

/// <summary>
/// Structured layout metadata constants for NTC Form 1-21 (Application for Duplicate of Permit/License/Certificate).
/// </summary>
public static class Ntc121Fields
{
    public static class Applicant
    {
        // Verified exact cell geometry on bundled ntc-1-21.pdf (Rev 01 03/31/2021):
        // Single full-name Applicant row: RECT X=142.9 Y=238.3 W=429.0 H=15.2
        public static readonly PdfField FullName = new("Applicant.FullName", 146.0, 249.5, Width: 420.0, FontSize: 8.0, IsBold: true, MinFontSize: 5.5);

        // Kept for backward compatibility with any external field references
        public static readonly PdfField LastName = FullName;
        public static readonly PdfField FirstName = FullName;
        public static readonly PdfField MiddleName = FullName;

        // Left col: RECT X=142.9 W=185.5 | Right col: RECT X=420.9 W=151.0
        public static readonly PdfField UnitRoomBldgNo = new("Applicant.UnitRoomBldgNo", 146.0, 264.5, Width: 178.0, FontSize: 8.0, MinFontSize: 5.5);
        public static readonly PdfField Street = new("Applicant.Street", 424.0, 264.5, Width: 144.0, FontSize: 8.0, MinFontSize: 5.5);

        public static readonly PdfField Barangay = new("Applicant.Barangay", 146.0, 279.6, Width: 178.0, FontSize: 8.0, MinFontSize: 5.5);
        public static readonly PdfField CityMunicipality = new("Applicant.CityMunicipality", 424.0, 279.6, Width: 144.0, FontSize: 8.0, MinFontSize: 5.5);

        public static readonly PdfField Province = new("Applicant.Province", 146.0, 294.7, Width: 178.0, FontSize: 8.0, MinFontSize: 5.5);
        public static readonly PdfField ZipCode = new("Applicant.ZipCode", 424.0, 294.7, Width: 144.0, FontSize: 8.0, MinFontSize: 5.5);

        public static readonly PdfField ContactNumber = new("Applicant.ContactNumber", 146.0, 309.8, Width: 178.0, FontSize: 8.0, MinFontSize: 5.5);
        public static readonly PdfField Email = new("Applicant.Email", 424.0, 309.8, Width: 144.0, FontSize: 8.0, MinFontSize: 5.5);
    }

    // 5-row lined circumstances area: Y=360..438 (15.1pt per ruled line)
    public static readonly PdfField CircumstancesOfLossMutilation = new(
        "CircumstancesOfLossMutilation",
        32.0,
        371.5,
        Width: 535.0,
        Height: 75.0,
        FontSize: 8.0,
        OverflowBehavior: OverflowBehavior.Wrap,
        MinFontSize: 5.5,
        LineHeight: 15.1);

    public static class PermitLicenseCert
    {
        // Particulars row sits ABOVE Circumstances on bundled ntc-1-21.pdf:
        // Number box: RECT X=166.1 Y=329.1 W=162.3 | Validity box: RECT X=420.9 Y=329.1 W=151.0
        public static readonly PdfField Type = new("PermitLicenseCert.Type", 169.0, 340.1, Width: 156.0, FontSize: 8.0, MinFontSize: 5.5);
        public static readonly PdfField Number = new("PermitLicenseCert.Number", 169.0, 340.1, Width: 156.0, FontSize: 8.0, MinFontSize: 5.5);
        public static readonly PdfField Validity = new("PermitLicenseCert.Validity", 424.0, 340.1, Width: 144.0, FontSize: 8.0, MinFontSize: 5.5);
    }

    public static class Declaration
    {
        // Signature box: RECT X=50.3 Y=529.3 W=301.3 H=15.2 (Center X = 200.95)
        public static readonly PdfField SignatoryName = new(
            "Declaration.SignatoryName",
            X: 200.95,
            Y: 540.5,
            Width: 294.0,
            HorizontalAlignment: HorizontalAlignment.Center,
            Anchor: PdfAnchor.BaselineCenter,
            FontSize: 8.0,
            IsBold: true,
            MinFontSize: 5.5);

        // Date box: RECT X=119.8 Y=572.8 W=162.3 H=16.4 (Center X = 200.95)
        public static readonly PdfField DateAccomplished = new(
            "Declaration.DateAccomplished",
            X: 200.95,
            Y: 584.5,
            Width: 156.0,
            HorizontalAlignment: HorizontalAlignment.Center,
            Anchor: PdfAnchor.BaselineCenter,
            FontSize: 8.0,
            MinFontSize: 5.5);
    }

    public static class Payment
    {
        // OR Box: RECT X=377.6 Y=506.6 W=171.2 H=83.1 (Right=548.8, Bottom=589.7, Center=463.2)
        public static readonly PdfField OrNo = new("Payment.OrNo", 450.0, 527.0, Width: 94.0, FontSize: 8.0, MinFontSize: 5.5);
        public static readonly PdfField OrDateMonthDay = new("Payment.OrDateMonthDay", 463.0, 539.0, Width: 44.0, FontSize: 8.0, MinFontSize: 5.5);
        public static readonly PdfField OrDateYear = new("Payment.OrDateYear", 524.0, 539.0, Width: 22.0, FontSize: 8.0, MinFontSize: 5.5);
        public static readonly PdfField Amount = new("Payment.Amount", 434.0, 552.0, Width: 110.0, FontSize: 8.0, MinFontSize: 5.5);
        public static readonly PdfField CollectingOfficer = new(
            "Payment.CollectingOfficer",
            X: 463.2,
            Y: 573.0,
            Width: 155.0,
            HorizontalAlignment: HorizontalAlignment.Center,
            Anchor: PdfAnchor.BaselineCenter,
            FontSize: 8.0,
            MinFontSize: 5.5);
    }
}
