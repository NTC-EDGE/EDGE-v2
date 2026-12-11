using System;
using System.Collections.Generic;
using EDGE.Domain.Common;
using EDGE.Domain.Enums;

namespace EDGE.Domain.Entities;

/// <summary>
/// Unified Accounts Code Structure (UACS) Chart of Accounts entry used across SOA generation,
/// Official Receipt classification, NGCDS clearing buckets, and BTr / COA / BIR Treasury reports.
/// Supports adding new accounts, editing metadata, linking Master Fees, and remapping retired or
/// superseded UACS codes onto a new target account via <see cref="MappedToUacsAccountId"/>.
/// </summary>
public class UacsAccount : AuditableEntity
{
    public string Code { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string? Description { get; set; }
    public string? LegalBasis { get; set; }
    public string FundClusterLabel { get; set; } = "BTr-NGAs Fees & Charges";
    public UacsAccountCategory AccountCategory { get; set; } = UacsAccountCategory.ServiceIncome;

    /// <summary>
    /// NGCDS clearing bucket pursuant to NTC MO No. 007-07-2026: "OtherFees" | "Suf" | "Dst" | "Uplrf".
    /// </summary>
    public string NgcdsBucket { get; set; } = "OtherFees";

    /// <summary>
    /// Daily Collection sub-column mapping: "Dst" | "RslLf" | "RocCf" | "Reg" | "SurFines" |
    /// "PermitPp" | "ConstCp" | "InspIf" | "AppAf" | "Srf" | "Suf" | "MiscDup".
    /// </summary>
    public string DailyReportColumn { get; set; } = "MiscDup";

    /// <summary>
    /// Optional code displayed on the printed SOA form when it differs from the BTr accounting code
    /// (e.g. "4-01-04-010" on SOA for Documentary Stamp Tax whose BTr/BIR liability code is "2-02-01-050").
    /// </summary>
    public string? SoaDisplayCode { get; set; }

    /// <summary>
    /// Comma-separated legacy or equivalent account codes that resolve directly to this account
    /// (e.g. "4-02-02-100" for Inspection Fees, or "4-01-04-010,40101010" for DST).
    /// </summary>
    public string? LegacyAliasCodes { get; set; }

    /// <summary>
    /// Optional self-referencing target account for remapping/superseding a retired or consolidated UACS code.
    /// Historical receipts & fees mapped to this account automatically roll up into the target account in reports.
    /// </summary>
    public Guid? MappedToUacsAccountId { get; set; }
    public virtual UacsAccount? MappedToUacsAccount { get; set; }

    public int DisplayOrder { get; set; } = 100;
    public bool IsTax { get; set; } = false;
    public bool IsSystemSeeded { get; set; } = false;
    public bool IsActive { get; set; } = true;

    public virtual ICollection<Fee> Fees { get; set; } = new List<Fee>();
    public virtual ICollection<UacsAccount> SupersededAccounts { get; set; } = new List<UacsAccount>();
}
