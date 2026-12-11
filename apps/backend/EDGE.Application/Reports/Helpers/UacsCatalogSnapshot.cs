using System;
using System.Collections.Generic;
using System.Linq;
using EDGE.Domain.Constants;
using EDGE.Domain.Entities;

namespace EDGE.Application.Reports.Helpers;

/// <summary>
/// Immutable per-request lookup snapshot built from database <see cref="UacsAccount"/> and <see cref="Fee"/>
/// records. Supports dynamic UACS account additions, legacy/SOA aliases, explicit Master Fee links,
/// and transitive <see cref="UacsAccount.MappedToUacsAccountId"/> remapping with cycle protection.
/// </summary>
public sealed class UacsCatalogSnapshot
{
    private readonly Dictionary<Guid, UacsAccount> _byId;
    private readonly Dictionary<string, UacsAccount> _byCodeOrAlias;
    private readonly Dictionary<string, UacsAccount> _byDigits;
    private readonly Dictionary<string, UacsAccount> _byFeeCode;
    private readonly Dictionary<string, UacsAccount> _byFeeName;

    public IReadOnlyList<UacsAccount> AllAccounts { get; }
    public IReadOnlyList<NgAccountDefinition> ActiveNgAccounts { get; }
    public IReadOnlyList<NgAccountDefinition> ActiveTaxAccounts { get; }

    private UacsCatalogSnapshot(
        IReadOnlyList<UacsAccount> accounts,
        IReadOnlyList<Fee> fees)
    {
        AllAccounts = accounts;
        _byId = new Dictionary<Guid, UacsAccount>();
        _byCodeOrAlias = new Dictionary<string, UacsAccount>(StringComparer.OrdinalIgnoreCase);
        _byDigits = new Dictionary<string, UacsAccount>(StringComparer.OrdinalIgnoreCase);
        _byFeeCode = new Dictionary<string, UacsAccount>(StringComparer.OrdinalIgnoreCase);
        _byFeeName = new Dictionary<string, UacsAccount>(StringComparer.OrdinalIgnoreCase);

        foreach (var account in accounts)
        {
            if (account == null || string.IsNullOrWhiteSpace(account.Code)) continue;
            _byId[account.Id] = account;
        }

        foreach (var account in accounts)
        {
            if (account == null || string.IsNullOrWhiteSpace(account.Code)) continue;
            RegisterCodeKey(account.Code, account, overwrite: true);

            if (!string.IsNullOrWhiteSpace(account.SoaDisplayCode))
            {
                RegisterCodeKey(account.SoaDisplayCode, account, overwrite: false);
            }

            if (!string.IsNullOrWhiteSpace(account.LegacyAliasCodes))
            {
                foreach (var alias in account.LegacyAliasCodes.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
                {
                    if (!string.IsNullOrWhiteSpace(alias))
                    {
                        RegisterCodeKey(alias, account, overwrite: false);
                    }
                }
            }
        }

        foreach (var fee in fees)
        {
            if (fee == null || !fee.UacsAccountId.HasValue) continue;
            if (!_byId.TryGetValue(fee.UacsAccountId.Value, out var linkedAccount)) continue;

            if (!string.IsNullOrWhiteSpace(fee.Code))
            {
                var rawCode = fee.Code.Trim().ToUpperInvariant();
                _byFeeCode.TryAdd(rawCode, linkedAccount);

                var canonical = FeeConstants.Codes.NormalizeCanonicalCode(rawCode, fee.Name);
                if (!string.IsNullOrWhiteSpace(canonical) && canonical != "FEE")
                {
                    _byFeeCode.TryAdd(canonical, linkedAccount);
                }
            }

            if (!string.IsNullOrWhiteSpace(fee.Name))
            {
                _byFeeName.TryAdd(fee.Name.Trim(), linkedAccount);
            }
        }

        var activeNg = accounts
            .Where(a => a != null && a.IsActive && !a.IsTax && !a.MappedToUacsAccountId.HasValue)
            .OrderBy(a => a.DisplayOrder)
            .ThenBy(a => a.Code, StringComparer.OrdinalIgnoreCase)
            .Select(ToNgDefinition)
            .ToList();

        ActiveNgAccounts = activeNg.Count > 0 ? activeNg : SoaUacsAccountMapper.OfficialNgAccounts;

        ActiveTaxAccounts = accounts
            .Where(a => a != null && a.IsActive && a.IsTax && !a.MappedToUacsAccountId.HasValue)
            .OrderBy(a => a.DisplayOrder)
            .ThenBy(a => a.Code, StringComparer.OrdinalIgnoreCase)
            .Select(ToNgDefinition)
            .ToList();
    }

    public static UacsCatalogSnapshot FromEntities(
        IEnumerable<UacsAccount> accounts,
        IEnumerable<Fee>? fees = null)
    {
        return new UacsCatalogSnapshot(
            accounts?.ToList() ?? new List<UacsAccount>(),
            fees?.ToList() ?? new List<Fee>());
    }

    private void RegisterCodeKey(string rawKey, UacsAccount account, bool overwrite)
    {
        var key = rawKey.Trim().ToUpperInvariant();
        if (string.IsNullOrWhiteSpace(key)) return;

        if (overwrite || !_byCodeOrAlias.ContainsKey(key))
        {
            _byCodeOrAlias[key] = account;
        }

        var digits = ExtractDigits(key);
        if (digits.Length == 8 && (overwrite || !_byDigits.ContainsKey(digits)))
        {
            _byDigits[digits] = account;
        }
    }

    private static NgAccountDefinition ToNgDefinition(UacsAccount a) =>
        new(
            Code: a.Code,
            Title: a.Title,
            LegalBasis: !string.IsNullOrWhiteSpace(a.LegalBasis) ? a.LegalBasis! : "NTC / GAM Vol. I",
            DefaultFundLabel: !string.IsNullOrWhiteSpace(a.FundClusterLabel) ? a.FundClusterLabel : "BTr-NGAs Fees & Charges");

    /// <summary>
    /// Follows <see cref="UacsAccount.MappedToUacsAccountId"/> transitively (with cycle protection)
    /// to obtain the effective reporting target account.
    /// </summary>
    public UacsAccount ResolveEffectiveAccount(UacsAccount account)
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

            if (!_byId.TryGetValue(nextId, out var next))
            {
                break;
            }

            current = next;
        }

        return current;
    }

    public bool TryFindByCode(string? code, out UacsAccount? account)
    {
        account = null;
        if (string.IsNullOrWhiteSpace(code)) return false;

        var raw = code.Trim().ToUpperInvariant();
        if (_byCodeOrAlias.TryGetValue(raw, out var exact))
        {
            account = ResolveEffectiveAccount(exact);
            return true;
        }

        var digits = ExtractDigits(raw);
        if (digits.Length == 8 && _byDigits.TryGetValue(digits, out var byDigits))
        {
            account = ResolveEffectiveAccount(byDigits);
            return true;
        }

        return false;
    }

    /// <summary>
    /// Attempts to match a fee code or description explicitly against the DB UACS catalog
    /// (by UACS code, SOA display code, legacy alias, or linked Master Fee).
    /// </summary>
    public bool TryResolveAccount(string? feeCode, string? description, out UacsAccount? account)
    {
        account = null;

        if (!string.IsNullOrWhiteSpace(feeCode))
        {
            if (TryFindByCode(feeCode, out var byCode))
            {
                account = byCode;
                return true;
            }

            var rawFeeCode = feeCode.Trim().ToUpperInvariant();
            if (_byFeeCode.TryGetValue(rawFeeCode, out var byFee))
            {
                account = ResolveEffectiveAccount(byFee);
                return true;
            }

            var canonical = FeeConstants.Codes.NormalizeCanonicalCode(rawFeeCode, description);
            if (!string.IsNullOrWhiteSpace(canonical) && canonical != "FEE" &&
                _byFeeCode.TryGetValue(canonical, out var byCanonicalFee))
            {
                account = ResolveEffectiveAccount(byCanonicalFee);
                return true;
            }
        }

        if (!string.IsNullOrWhiteSpace(description) &&
            _byFeeName.TryGetValue(description.Trim(), out var byFeeName))
        {
            account = ResolveEffectiveAccount(byFeeName);
            return true;
        }

        return false;
    }

    public string ResolveTargetCode(string code)
    {
        if (TryFindByCode(code, out var target) && target != null)
        {
            return target.Code;
        }
        return code;
    }

    public bool IsTaxAccountCode(string? code)
    {
        if (string.IsNullOrWhiteSpace(code)) return false;
        if (string.Equals(code.Trim(), SoaUacsAccountMapper.CodeDstDueToBir, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }
        return TryFindByCode(code, out var acc) && acc != null && acc.IsTax;
    }

    private static string ExtractDigits(string input)
    {
        var chars = new char[input.Length];
        int count = 0;
        for (int i = 0; i < input.Length; i++)
        {
            if (char.IsDigit(input[i]))
            {
                chars[count++] = input[i];
            }
        }
        return count == 0 ? string.Empty : new string(chars, 0, count);
    }
}
