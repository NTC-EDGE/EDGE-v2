using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Reports.Helpers;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace EDGE.Infrastructure.Persistence;

/// <summary>
/// Idempotently seeds the official NTC / BTr / COA UACS Chart of Accounts and links existing
/// seeded Master Fees to their default UACS accounts. Respects admin edits via <c>LastModifiedBy</c>
/// so any customized UACS titles, remappings, or fee links are never overwritten on restart.
/// </summary>
public static class UacsAccountDataSeeder
{
    private static bool IsAdminModified(EDGE.Domain.Common.AuditableEntity entity) =>
        !string.IsNullOrWhiteSpace(entity.LastModifiedBy) &&
        !entity.LastModifiedBy.Equals("System", StringComparison.OrdinalIgnoreCase);

    public sealed record SeedUacsSpec(
        string Code,
        string Title,
        string Description,
        string LegalBasis,
        string FundClusterLabel,
        UacsAccountCategory Category,
        string NgcdsBucket,
        string DailyReportColumn,
        string? SoaDisplayCode,
        string? LegacyAliasCodes,
        int DisplayOrder,
        bool IsTax);

    public static readonly IReadOnlyList<SeedUacsSpec> DefaultAccounts = new[]
    {
        new SeedUacsSpec(
            Code: "4-02-01-010",
            Title: "Permit Fees",
            Description: "Purchase, Possess/Storage, Construction, Dealer/Reseller/Service Center, Import, Transport, Sell/Transfer, Demo & Special Permits",
            LegalBasis: "Act 3846 / EO 546",
            FundClusterLabel: "BTr-NGAs Fees & Charges",
            Category: UacsAccountCategory.ServiceIncome,
            NgcdsBucket: "OtherFees",
            DailyReportColumn: "PermitPp",
            SoaDisplayCode: null,
            LegacyAliasCodes: null,
            DisplayOrder: 10,
            IsTax: false),
        new SeedUacsSpec(
            Code: "4-02-01-020",
            Title: "Registration Fees",
            Description: "Radio Transceivers, Telecom, VAS & CPE Equipment Registration Fees",
            LegalBasis: "EO 546 / NTC MC",
            FundClusterLabel: "BTr-NGAs Fees & Charges",
            Category: UacsAccountCategory.ServiceIncome,
            NgcdsBucket: "OtherFees",
            DailyReportColumn: "Reg",
            SoaDisplayCode: null,
            LegacyAliasCodes: null,
            DisplayOrder: 20,
            IsTax: false),
        new SeedUacsSpec(
            Code: "4-02-01-030",
            Title: "Examination Fees",
            Description: "Commercial and Non-Commercial Radio Operator & Amateur Examinations",
            LegalBasis: "Act 3846 / RA 11032",
            FundClusterLabel: "BTr-NGAs Fees & Charges",
            Category: UacsAccountCategory.ServiceIncome,
            NgcdsBucket: "OtherFees",
            DailyReportColumn: "MiscDup",
            SoaDisplayCode: null,
            LegacyAliasCodes: null,
            DisplayOrder: 30,
            IsTax: false),
        new SeedUacsSpec(
            Code: "4-02-01-040",
            Title: "Clearance and Certification Fees",
            Description: "Clearances, Certifications, Verifications, Authentications, Duplicate Copies & Accreditations",
            LegalBasis: "EO 546 / NTC Charter",
            FundClusterLabel: "BTr-NGAs Fees & Charges",
            Category: UacsAccountCategory.ServiceIncome,
            NgcdsBucket: "OtherFees",
            DailyReportColumn: "MiscDup",
            SoaDisplayCode: null,
            LegacyAliasCodes: null,
            DisplayOrder: 40,
            IsTax: false),
        new SeedUacsSpec(
            Code: "4-02-01-060",
            Title: "Licensing Fees",
            Description: "Radio Station Licenses (RSL), Radio Operator Certificates (ROC) & License Modifications",
            LegalBasis: "Act 3846 / RA 7925",
            FundClusterLabel: "BTr-NGAs Fees & Charges",
            Category: UacsAccountCategory.ServiceIncome,
            NgcdsBucket: "OtherFees",
            DailyReportColumn: "RslLf",
            SoaDisplayCode: null,
            LegacyAliasCodes: null,
            DisplayOrder: 50,
            IsTax: false),
        new SeedUacsSpec(
            Code: "4-02-01-070",
            Title: "Supervision & Regulation Enforcement Fees",
            Description: "Supervision and Regulation Enforcement Fees (SRF)",
            LegalBasis: "CA 146 / RA 7925",
            FundClusterLabel: "BTr-NGAs Fees & Charges",
            Category: UacsAccountCategory.ServiceIncome,
            NgcdsBucket: "OtherFees",
            DailyReportColumn: "Srf",
            SoaDisplayCode: null,
            LegacyAliasCodes: null,
            DisplayOrder: 60,
            IsTax: false),
        new SeedUacsSpec(
            Code: "4-02-01-080",
            Title: "Spectrum Usage Fees (SUF)",
            Description: "Annual Spectrum User's Fee remitted to BTr-NTC DICT-SAGF",
            LegalBasis: "RA 7925 Sec. 15 / MO 007-07-2026",
            FundClusterLabel: "BTr-NTC DICT-SAGF",
            Category: UacsAccountCategory.ServiceIncome,
            NgcdsBucket: "Suf",
            DailyReportColumn: "Suf",
            SoaDisplayCode: null,
            LegacyAliasCodes: null,
            DisplayOrder: 70,
            IsTax: false),
        new SeedUacsSpec(
            Code: "4-02-01-100",
            Title: "Inspection Fees",
            Description: "Technical Site and Radio Station Inspection Fees",
            LegalBasis: "Act 3846 / NTC Schedule",
            FundClusterLabel: "BTr-NGAs Fees & Charges",
            Category: UacsAccountCategory.ServiceIncome,
            NgcdsBucket: "OtherFees",
            DailyReportColumn: "InspIf",
            SoaDisplayCode: null,
            LegacyAliasCodes: "4-02-02-100",
            DisplayOrder: 80,
            IsTax: false),
        new SeedUacsSpec(
            Code: "4-02-01-130",
            Title: "Processing / Filing Fees",
            Description: "Application Evaluation, Filing and Processing Fees",
            LegalBasis: "EO 546 / NTC Schedule",
            FundClusterLabel: "BTr-NGAs Fees & Charges",
            Category: UacsAccountCategory.ServiceIncome,
            NgcdsBucket: "OtherFees",
            DailyReportColumn: "AppAf",
            SoaDisplayCode: null,
            LegacyAliasCodes: null,
            DisplayOrder: 90,
            IsTax: false),
        new SeedUacsSpec(
            Code: "4-02-01-140",
            Title: "Fines and Penalties - Service Income",
            Description: "Late Renewal Surcharges, RSL/ROC/SUF Penalties and Administrative Fines",
            LegalBasis: "Act 3846 / NTC Schedule",
            FundClusterLabel: "BTr-NGAs Fees & Charges",
            Category: UacsAccountCategory.ServiceIncome,
            NgcdsBucket: "OtherFees",
            DailyReportColumn: "SurFines",
            SoaDisplayCode: null,
            LegacyAliasCodes: null,
            DisplayOrder: 100,
            IsTax: false),
        new SeedUacsSpec(
            Code: "4-02-02-040",
            Title: "Seminar / Training Fees",
            Description: "Amateur Radio Orientation and Special Radio Operator Seminar Fees",
            LegalBasis: "NTC Amateur Guidelines",
            FundClusterLabel: "BTr-NGAs Fees & Charges",
            Category: UacsAccountCategory.BusinessIncome,
            NgcdsBucket: "OtherFees",
            DailyReportColumn: "MiscDup",
            SoaDisplayCode: null,
            LegacyAliasCodes: null,
            DisplayOrder: 110,
            IsTax: false),
        new SeedUacsSpec(
            Code: "4-02-01-990",
            Title: "Other Service Income",
            Description: "Other Regulatory and Miscellaneous Service Fees",
            LegalBasis: "GAM Vol. I / EO 546",
            FundClusterLabel: "BTr-NGAs Fees & Charges",
            Category: UacsAccountCategory.ServiceIncome,
            NgcdsBucket: "OtherFees",
            DailyReportColumn: "MiscDup",
            SoaDisplayCode: null,
            LegacyAliasCodes: null,
            DisplayOrder: 120,
            IsTax: false),
        new SeedUacsSpec(
            Code: "4-06-01-010",
            Title: "Other Non-Operating Income",
            Description: "Non-Operating National Government Collections",
            LegalBasis: "GAM Vol. I",
            FundClusterLabel: "BTr-NGAs Fees & Charges",
            Category: UacsAccountCategory.NonOperatingIncome,
            NgcdsBucket: "OtherFees",
            DailyReportColumn: "MiscDup",
            SoaDisplayCode: null,
            LegacyAliasCodes: null,
            DisplayOrder: 130,
            IsTax: false),
        new SeedUacsSpec(
            Code: "4-06-09-990",
            Title: "Miscellaneous Income",
            Description: "General Miscellaneous National Government Income",
            LegalBasis: "GAM Vol. I",
            FundClusterLabel: "BTr-NGAs Fees & Charges",
            Category: UacsAccountCategory.NonOperatingIncome,
            NgcdsBucket: "OtherFees",
            DailyReportColumn: "MiscDup",
            SoaDisplayCode: null,
            LegacyAliasCodes: null,
            DisplayOrder: 140,
            IsTax: false),
        new SeedUacsSpec(
            Code: "2-02-01-050",
            Title: "Due to BIR — Documentary Stamp Tax (DST)",
            Description: "Constructive Affixture Documentary Stamp Tax remitted to BTr-BIR-Doc Stamp (SOA 4-01-04-010)",
            LegalBasis: "NIRC Sec. 188 / RA 10963",
            FundClusterLabel: "BTr-BIR-Doc Stamp (IATF)",
            Category: UacsAccountCategory.TaxTrustLiability,
            NgcdsBucket: "Dst",
            DailyReportColumn: "Dst",
            SoaDisplayCode: "4-01-04-010",
            LegacyAliasCodes: "4-01-04-010,40101010",
            DisplayOrder: 150,
            IsTax: true),
    };

    public static async Task SeedAsync(
        ApplicationDbContext context,
        ILogger? logger = null,
        CancellationToken cancellationToken = default)
    {
        var existingAccounts = await context.UacsAccounts
            .IgnoreQueryFilters()
            .ToListAsync(cancellationToken);

        var byCode = new Dictionary<string, UacsAccount>(StringComparer.OrdinalIgnoreCase);
        foreach (var acc in existingAccounts)
        {
            if (!string.IsNullOrWhiteSpace(acc.Code))
            {
                byCode[acc.Code.Trim()] = acc;
            }
        }

        int addedCount = 0;
        foreach (var spec in DefaultAccounts)
        {
            if (!byCode.TryGetValue(spec.Code, out var existing))
            {
                var entity = new UacsAccount
                {
                    Id = Guid.NewGuid(),
                    Code = spec.Code,
                    Title = spec.Title,
                    Description = spec.Description,
                    LegalBasis = spec.LegalBasis,
                    FundClusterLabel = spec.FundClusterLabel,
                    AccountCategory = spec.Category,
                    NgcdsBucket = spec.NgcdsBucket,
                    DailyReportColumn = spec.DailyReportColumn,
                    SoaDisplayCode = spec.SoaDisplayCode,
                    LegacyAliasCodes = spec.LegacyAliasCodes,
                    DisplayOrder = spec.DisplayOrder,
                    IsTax = spec.IsTax,
                    IsSystemSeeded = true,
                    IsActive = true,
                    CreatedBy = "System",
                    LastModifiedBy = "System"
                };
                context.UacsAccounts.Add(entity);
                byCode[spec.Code] = entity;
                addedCount++;
            }
            else if (!IsAdminModified(existing))
            {
                // Keep system-seeded metadata fresh if no admin has edited it yet
                existing.Title = spec.Title;
                existing.Description = spec.Description;
                existing.LegalBasis = spec.LegalBasis;
                existing.FundClusterLabel = spec.FundClusterLabel;
                existing.AccountCategory = spec.Category;
                existing.NgcdsBucket = spec.NgcdsBucket;
                existing.DailyReportColumn = spec.DailyReportColumn;
                existing.SoaDisplayCode = spec.SoaDisplayCode;
                existing.LegacyAliasCodes = spec.LegacyAliasCodes;
                existing.DisplayOrder = spec.DisplayOrder;
                existing.IsTax = spec.IsTax;
                existing.IsSystemSeeded = true;
                if (existing.IsDeleted)
                {
                    existing.IsDeleted = false;
                }
            }
        }

        if (addedCount > 0 || context.ChangeTracker.HasChanges())
        {
            await context.SaveChangesAsync(cancellationToken);
        }

        // Backfill Fee.UacsAccountId for any existing Fees that are not yet linked to a UACS account
        var unlinkedFees = await context.Fees
            .Where(f => f.UacsAccountId == null)
            .ToListAsync(cancellationToken);

        int linkedCount = 0;
        foreach (var fee in unlinkedFees)
        {
            string resolvedUacsCode = SoaUacsAccountMapper.ResolveUacsAccountCode(fee.Code, fee.Name);
            if (byCode.TryGetValue(resolvedUacsCode, out var matchedAccount))
            {
                fee.UacsAccountId = matchedAccount.Id;
                linkedCount++;
            }
        }

        if (linkedCount > 0)
        {
            await context.SaveChangesAsync(cancellationToken);
        }

        logger?.LogInformation(
            "UacsAccountDataSeeder completed: {AddedCount} UACS accounts added, {LinkedCount} fees linked to default UACS accounts.",
            addedCount,
            linkedCount);
    }
}
