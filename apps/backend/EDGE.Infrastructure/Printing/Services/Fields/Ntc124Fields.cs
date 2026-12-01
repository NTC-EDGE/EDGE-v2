using EDGE.Infrastructure.Printing.Models;

namespace EDGE.Infrastructure.Printing.Services.Fields;

/// <summary>
/// Structured layout metadata constants for NTC Form 1-24 (Affidavit of Ownership and Loss with Undertaking).
/// </summary>
public static class Ntc124Fields
{
    public static class ActionRequested
    {
        public static readonly PdfField Block = new("Action.Block", 247.5, 186.5);
        public static readonly PdfField Unblock = new("Action.Unblock", 315.5, 186.5);
    }

    public static class Affiant
    {
        // Verified exact underline spans on NTC1-24.pdf:
        // Line 1 (Y=118.0): I, _____(88..315)_____ of legal age...
        // Line 2 (Y=133.0): _____(73.4..432)_____ with telephone number
        // Line 3 (Y=148.0): _____(75..258)_____ and with office address at _____(378..528)_____
        // Line 4 (Y=163.0): and office telephone number _____(226..378)_____ law do hereby...
        public static readonly PdfField Name = new("Affiant.Name", 92.0, 116.5, Width: 220.0, FontSize: 8.0, IsBold: true, MinFontSize: 5.5);
        public static readonly PdfField Address = new("Affiant.Address", 76.0, 131.5, Width: 352.0, FontSize: 8.0, MinFontSize: 5.5);
        public static readonly PdfField TelephoneNumber = new("Affiant.TelephoneNumber", 78.0, 146.5, Width: 178.0, FontSize: 8.0, MinFontSize: 5.5);
        public static readonly PdfField OfficeAddress = new("Affiant.OfficeAddress", 380.0, 146.5, Width: 146.0, FontSize: 8.0, MinFontSize: 5.5);
        public static readonly PdfField OfficeTelephoneNumber = new("Affiant.OfficeTelephoneNumber", 230.0, 161.5, Width: 145.0, FontSize: 8.0, MinFontSize: 5.5);
    }

    public static class MobileDetails
    {
        // Make/Model/Type col: X=59.8..197.7 (W=137.9) | 15-box IMEI grid: X=197.9..542.8 (W=344.9 -> 22.993pt/cell)
        // Row 1: Y=221.0..236.2 (baseline 231.5) | Row 2: Y=236.0..251.2 (baseline 246.5)
        public const double ImeiGridLeftX = 197.9;
        public const double ImeiCellWidth = 344.9 / 15.0;
        public const double ImeiRow1Y = 231.5;
        public const double ImeiRow2Y = 246.5;

        // 9-box SIM grid after printed "0 | 9": X=220.7..428.0 (W=207.3 -> 23.033pt/cell)
        // Row 1: Y=277.5..292.7 (baseline 288.1) | Row 2: Y=292.5..307.7 (baseline 303.1)
        public const double SimGridLeftX = 220.7;
        public const double SimCellWidth = 207.3 / 9.0;
        public const double SimRow1Y = 288.1;
        public const double SimRow2Y = 303.1;

        public static readonly PdfField MakeModelType = new("Mobile.MakeModelType", 63.0, 231.5, Width: 131.0, FontSize: 7.5, MinFontSize: 5.5);
        public static readonly PdfField MakeModelTypeRow2 = new("Mobile.MakeModelType.2", 63.0, 246.5, Width: 131.0, FontSize: 7.5, MinFontSize: 5.5);

        public static readonly PdfField ImeiNo = new("Mobile.ImeiNo", 201.0, 231.5, Width: 338.0, FontSize: 8.0, IsBold: true, MinFontSize: 5.5);
        public static readonly PdfField ImeiNoRow2 = new("Mobile.ImeiNo.2", 201.0, 246.5, Width: 338.0, FontSize: 8.0, IsBold: true, MinFontSize: 5.5);

        public static readonly PdfField SimMobileNumber = new("Mobile.SimMobileNumber", 224.0, 288.1, Width: 200.0, FontSize: 8.0, IsBold: true, MinFontSize: 5.5);
        public static readonly PdfField SimMobileNumberRow2 = new("Mobile.SimMobileNumber.2", 224.0, 303.1, Width: 200.0, FontSize: 8.0, IsBold: true, MinFontSize: 5.5);

        public static PdfField ImeiDigitCell(int row, int col) => new(
            $"Mobile.Imei.{row + 1}.{col + 1}",
            X: ImeiGridLeftX + ((col + 0.5) * ImeiCellWidth),
            Y: row == 0 ? ImeiRow1Y : ImeiRow2Y,
            Width: ImeiCellWidth - 2.0,
            HorizontalAlignment: HorizontalAlignment.Center,
            Anchor: PdfAnchor.BaselineCenter,
            FontSize: 8.5,
            IsBold: true);

        public static PdfField SimDigitCell(int row, int col) => new(
            $"Mobile.Sim.{row + 1}.{col + 1}",
            X: SimGridLeftX + ((col + 0.5) * SimCellWidth),
            Y: row == 0 ? SimRow1Y : SimRow2Y,
            Width: SimCellWidth - 2.0,
            HorizontalAlignment: HorizontalAlignment.Center,
            Anchor: PdfAnchor.BaselineCenter,
            FontSize: 8.5,
            IsBold: true);
    }

    public static class ProofOfOwnership
    {
        public static readonly PdfField CopyGovernmentId = new("Proof.CopyGovernmentId", 71.2, 383.0);
        public static readonly PdfField CopySchoolId = new("Proof.CopySchoolId", 71.2, 397.0);
        public static readonly PdfField CopyBirthCertOrNbi = new("Proof.CopyBirthCertOrNbi", 71.2, 413.0);
        public static readonly PdfField ProofOfOwnershipReceipt = new("Proof.ProofOfOwnershipReceipt", 71.2, 452.0);
        public static readonly PdfField BoxWithImei = new("Proof.BoxWithImei", 71.2, 467.0);
        public static readonly PdfField CertificateOfPurchase = new("Proof.CertificateOfPurchase", 71.2, 482.0);
        public static readonly PdfField AffidavitInAbsence = new("Proof.AffidavitInAbsence", 71.2, 497.0);
    }

    public static class Incident
    {
        public static readonly PdfField LostMisplaced = new("Incident.LostMisplaced", 71.2, 537.0);
        public static readonly PdfField Stolen = new("Incident.Stolen", 71.2, 552.0);

        public static readonly PdfField Male = new("Incident.Male", 278.3, 537.0);
        public static readonly PdfField Female = new("Incident.Female", 278.3, 552.0);

        public static readonly PdfField Below18 = new("Incident.Below18", 370.3, 537.0);
        public static readonly PdfField Age18_29 = new("Incident.Age18_29", 439.3, 537.0);
        public static readonly PdfField Age30_39 = new("Incident.Age30_39", 508.3, 537.0);
        public static readonly PdfField Age40_49 = new("Incident.Age40_49", 370.3, 552.0);
        public static readonly PdfField Age50_59 = new("Incident.Age50_59", 439.3, 552.0);
        public static readonly PdfField Age60Up = new("Incident.Age60Up", 508.3, 552.0);

        public static readonly PdfField Daytime = new("Incident.Daytime", 370.3, 581.0);
        public static readonly PdfField Nighttime = new("Incident.Nighttime", 439.3, 581.0);

        public static readonly PdfField PlaceOfIncident = new("Incident.PlaceOfIncident", 180.0, 569.0, Width: 360.0, FontSize: 8.0, MinFontSize: 5.5);
        public static readonly PdfField DateOfIncident = new("Incident.DateOfIncident", 180.0, 583.5, Width: 170.0, FontSize: 8.0, MinFontSize: 5.5);
    }

    public static class Declaration
    {
        public static readonly PdfField SignatoryName = new(
            "Declaration.SignatoryName",
            X: 439.8,
            Y: 648.5,
            Width: 198.0,
            HorizontalAlignment: HorizontalAlignment.Center,
            Anchor: PdfAnchor.BaselineCenter,
            FontSize: 8.0,
            IsBold: true,
            MinFontSize: 5.5);
    }

    public static class NotaryPublic
    {
        public static readonly PdfField SubscribedDay = new("Notary.SubscribedDay", 275.0, 711.0, FontSize: 8.0);
        public static readonly PdfField SubscribedMonthYear = new("Notary.SubscribedMonthYear", 370.0, 711.0, FontSize: 8.0);
        public static readonly PdfField ResidenceCertNo = new("Notary.ResidenceCertNo", 275.0, 725.0, FontSize: 8.0);
        public static readonly PdfField IssuedAt = new("Notary.IssuedAt", 380.0, 725.0, FontSize: 8.0);
        public static readonly PdfField IssuedDate = new("Notary.IssuedDate", 490.0, 725.0, FontSize: 8.0);

        public static readonly PdfField DocNo = new("Notary.DocNo", 100.0, 745.0, FontSize: 8.0);
        public static readonly PdfField PageNo = new("Notary.PageNo", 100.0, 759.0, FontSize: 8.0);
        public static readonly PdfField BookNo = new("Notary.BookNo", 100.0, 773.0, FontSize: 8.0);
        public static readonly PdfField SeriesOf = new("Notary.SeriesOf", 100.0, 787.0, FontSize: 8.0);
    }
}
