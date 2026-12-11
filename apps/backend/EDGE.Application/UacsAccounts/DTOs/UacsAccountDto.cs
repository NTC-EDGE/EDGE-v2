using System;
using System.Collections.Generic;
using System.Linq;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.UacsAccounts.DTOs;

public sealed record UacsAccountDto(
    Guid Id,
    string Code,
    string Title,
    string? Description,
    string? LegalBasis,
    string FundClusterLabel,
    string AccountCategory,
    string NgcdsBucket,
    string DailyReportColumn,
    string? SoaDisplayCode,
    string? LegacyAliasCodes,
    Guid? MappedToUacsAccountId,
    string? MappedToUacsAccountCode,
    string? MappedToUacsAccountTitle,
    string EffectiveTargetCode,
    int DisplayOrder,
    bool IsTax,
    bool IsSystemSeeded,
    bool IsActive,
    int LinkedFeeCount,
    int SupersededAccountCount,
    DateTime CreatedAt,
    DateTime? LastModifiedAt
);

public static class UacsAccountValidationConstants
{
    public static readonly IReadOnlySet<string> ValidNgcdsBuckets = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "OtherFees",
        "Suf",
        "Dst",
        "Uplrf"
    };

    public static readonly IReadOnlySet<string> ValidDailyReportColumns = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "Dst",
        "RslLf",
        "RocCf",
        "Reg",
        "SurFines",
        "PermitPp",
        "ConstCp",
        "InspIf",
        "AppAf",
        "Srf",
        "Suf",
        "MiscDup"
    };

    public static string NormalizeNgcdsBucket(string? bucket)
    {
        if (string.IsNullOrWhiteSpace(bucket)) return "OtherFees";
        return bucket.Trim() switch
        {
            var b when b.Equals("Suf", StringComparison.OrdinalIgnoreCase) => "Suf",
            var b when b.Equals("Dst", StringComparison.OrdinalIgnoreCase) => "Dst",
            var b when b.Equals("Uplrf", StringComparison.OrdinalIgnoreCase) => "Uplrf",
            _ => "OtherFees"
        };
    }

    public static string NormalizeDailyReportColumn(string? column)
    {
        if (string.IsNullOrWhiteSpace(column)) return "MiscDup";
        foreach (var valid in ValidDailyReportColumns)
        {
            if (valid.Equals(column.Trim(), StringComparison.OrdinalIgnoreCase))
            {
                return valid;
            }
        }
        return "MiscDup";
    }

    public static bool TryParseAccountCategory(string? value, out UacsAccountCategory category)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            category = UacsAccountCategory.ServiceIncome;
            return true;
        }
        return Enum.TryParse(value.Trim(), ignoreCase: true, out category);
    }

    /// <summary>
    /// Detects whether mapping <paramref name="sourceId"/> to <paramref name="targetId"/> would
    /// create a self-reference or cycle (e.g. A -&gt; B -&gt; A).
    /// </summary>
    public static bool WouldCreateCycle(
        Guid sourceId,
        Guid targetId,
        IReadOnlyDictionary<Guid, UacsAccount> accountsById)
    {
        if (sourceId == targetId)
        {
            return true;
        }

        var visited = new HashSet<Guid> { sourceId };
        Guid? current = targetId;
        while (current.HasValue)
        {
            if (!visited.Add(current.Value))
            {
                return true;
            }

            if (!accountsById.TryGetValue(current.Value, out var nextAccount))
            {
                break;
            }

            current = nextAccount.MappedToUacsAccountId;
        }

        return false;
    }

    public static string ResolveEffectiveTargetCode(
        UacsAccount account,
        IReadOnlyDictionary<Guid, UacsAccount>? accountsById = null)
    {
        var current = account;
        var visited = new HashSet<Guid> { current.Id };

        while (current.MappedToUacsAccountId.HasValue)
        {
            var nextId = current.MappedToUacsAccountId.Value;
            if (!visited.Add(nextId))
            {
                break;
            }

            UacsAccount? next = null;
            if (accountsById != null)
            {
                accountsById.TryGetValue(nextId, out next);
            }
            next ??= current.MappedToUacsAccount;

            if (next == null)
            {
                break;
            }

            current = next;
        }

        return current.Code;
    }

    public static UacsAccountDto ToDto(
        UacsAccount account,
        IReadOnlyDictionary<Guid, UacsAccount>? accountsById = null,
        IReadOnlyDictionary<Guid, int>? linkedFeeCounts = null,
        IReadOnlyDictionary<Guid, int>? supersededCounts = null)
    {
        UacsAccount? mappedTarget = account.MappedToUacsAccount;
        if (mappedTarget == null && account.MappedToUacsAccountId.HasValue && accountsById != null)
        {
            accountsById.TryGetValue(account.MappedToUacsAccountId.Value, out mappedTarget);
        }

        int linkedCount = linkedFeeCounts != null && linkedFeeCounts.TryGetValue(account.Id, out var fc)
            ? fc
            : (account.Fees?.Count ?? 0);

        int supersededCount = supersededCounts != null && supersededCounts.TryGetValue(account.Id, out var sc)
            ? sc
            : (account.SupersededAccounts?.Count ?? 0);

        return new UacsAccountDto(
            Id: account.Id,
            Code: account.Code,
            Title: account.Title,
            Description: account.Description,
            LegalBasis: account.LegalBasis,
            FundClusterLabel: account.FundClusterLabel,
            AccountCategory: account.AccountCategory.ToString(),
            NgcdsBucket: account.NgcdsBucket,
            DailyReportColumn: account.DailyReportColumn,
            SoaDisplayCode: account.SoaDisplayCode,
            LegacyAliasCodes: account.LegacyAliasCodes,
            MappedToUacsAccountId: account.MappedToUacsAccountId,
            MappedToUacsAccountCode: mappedTarget?.Code,
            MappedToUacsAccountTitle: mappedTarget?.Title,
            EffectiveTargetCode: ResolveEffectiveTargetCode(account, accountsById),
            DisplayOrder: account.DisplayOrder,
            IsTax: account.IsTax,
            IsSystemSeeded: account.IsSystemSeeded,
            IsActive: account.IsActive,
            LinkedFeeCount: linkedCount,
            SupersededAccountCount: supersededCount,
            CreatedAt: account.CreatedAt,
            LastModifiedAt: account.LastModifiedAt
        );
    }
}
