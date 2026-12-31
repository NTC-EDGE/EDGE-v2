using System;
using System.Collections.Generic;

namespace EDGE.Domain.Authorization;

/// <summary>
/// Centralized authorization policy and helper for evaluating administrative roles, claims, and identities.
/// Eliminates fragmented string matching across service layers.
/// </summary>
public static class AdministrativeIdentityPolicy
{
    private static readonly HashSet<string> AdministrativeRoleKeys = new(StringComparer.OrdinalIgnoreCase)
    {
        "admin",
        "administrator",
        "superadmin",
        "super_admin",
        "super-admin",
        "systemadmin",
        "system_admin",
        "system-admin",
        "tenantadmin",
        "tenant_admin",
        "tenant-admin",
        "regionaladmin",
        "regional_admin",
        "regional-admin",
        "regionaldirector",
        "regional_director",
        "regional-director",
        "director"
    };

    private static readonly HashSet<string> SuperAdminRoleKeys = new(StringComparer.OrdinalIgnoreCase)
    {
        "superadmin",
        "super_admin",
        "super-admin",
        "systemadmin",
        "system_admin",
        "system-admin",
        "org:superadmin",
        "org:super_admin",
        "org:super-admin",
        "org:systemadmin",
        "org:system_admin",
        "org:system-admin",
        "org:superadministrator",
        "org:super administrator",
        "super administrator",
        "superadministrator",
        "system administrator",
        "systemadministrator"
    };

    private static readonly HashSet<string> SeedAdministrativeEmails = new(StringComparer.OrdinalIgnoreCase)
    {
        "superadmin@ntcedge.com",
        "admin@ntcedge.com"
    };

    private static readonly HashSet<string> SeedSuperAdminEmails = new(StringComparer.OrdinalIgnoreCase)
    {
        "superadmin@ntcedge.com"
    };

    /// <summary>
    /// Checks whether a given role key, role name, or claim indicates an administrative role,
    /// including tenant-prefixed custom role keys (e.g. "r4a.admin", "ntcr7.regional_director").
    /// </summary>
    public static bool IsAdministrativeRole(string? roleKey)
    {
        if (string.IsNullOrWhiteSpace(roleKey)) return false;
        var trimmed = roleKey.Trim();
        if (AdministrativeRoleKeys.Contains(trimmed)) return true;

        var normalized = trimmed.Replace("-", "").Replace("_", "").Replace(" ", "");
        if (AdministrativeRoleKeys.Contains(normalized)) return true;

        // Support tenant-prefixed custom role keys such as "ntcr7.admin" or "r4a.regional_director"
        var lastDotIndex = trimmed.LastIndexOf('.');
        if (lastDotIndex >= 0 && lastDotIndex < trimmed.Length - 1)
        {
            var suffix = trimmed[(lastDotIndex + 1)..].Trim();
            if (AdministrativeRoleKeys.Contains(suffix)) return true;
            var normalizedSuffix = suffix.Replace("-", "").Replace("_", "").Replace(" ", "");
            if (AdministrativeRoleKeys.Contains(normalizedSuffix)) return true;
        }

        // Token-based check for tenant-scoped custom administrative role names/keys (e.g. "region_7_admin", "Region VII Regional Director")
        var tokens = trimmed.ToLowerInvariant()
            .Split(new[] { '.', '-', '_', ' ', '(', ')' }, StringSplitOptions.RemoveEmptyEntries);
        foreach (var token in tokens)
        {
            if (token is "admin" or "administrator" or "director" or "superadmin" or "tenantadmin" or "regionaladmin" or "regionaldirector")
            {
                return true;
            }
        }

        return false;
    }

    /// <summary>
    /// Checks whether a given role key, role name, or claim indicates a super administrator role.
    /// </summary>
    public static bool IsSuperAdminRole(string? roleKey)
    {
        if (string.IsNullOrWhiteSpace(roleKey)) return false;
        var trimmed = roleKey.Trim();
        if (SuperAdminRoleKeys.Contains(trimmed)) return true;
        var normalized = trimmed.Replace("-", "").Replace("_", "").Replace(" ", "");
        return SuperAdminRoleKeys.Contains(normalized);
    }

    /// <summary>
    /// Checks whether an email matches a known seed administrative account.
    /// </summary>
    public static bool IsAdministrativeEmail(string? email)
    {
        if (string.IsNullOrWhiteSpace(email)) return false;
        var clean = email.Trim().ToLowerInvariant();
        return SeedAdministrativeEmails.Contains(clean);
    }

    /// <summary>
    /// Checks whether an email matches a known seed super administrator account.
    /// </summary>
    public static bool IsSuperAdminEmail(string? email)
    {
        if (string.IsNullOrWhiteSpace(email)) return false;
        var clean = email.Trim().ToLowerInvariant();
        return SeedSuperAdminEmails.Contains(clean);
    }

    /// <summary>
    /// Checks whether a role key or display name indicates a Cashier / Collecting Officer role,
    /// including tenant-prefixed custom roles (e.g. "r4a.cashier", "Regional Cashier III").
    /// </summary>
    public static bool IsCashierRole(string? roleKeyOrName)
    {
        if (string.IsNullOrWhiteSpace(roleKeyOrName)) return false;
        var tokens = roleKeyOrName.Trim().ToLowerInvariant()
            .Split(new[] { '.', '-', '_', ' ', '(', ')' }, StringSplitOptions.RemoveEmptyEntries);
        foreach (var token in tokens)
        {
            if (token is "cashier" or "cashiering" or "collecting" or "collector")
            {
                return true;
            }
        }
        return false;
    }

    /// <summary>
    /// Checks whether a role key or display name indicates an Accountant / Accounting Officer role,
    /// including tenant-prefixed custom roles (e.g. "ntcr7.accountant", "Regional Accountant III").
    /// </summary>
    public static bool IsAccountantRole(string? roleKeyOrName)
    {
        if (string.IsNullOrWhiteSpace(roleKeyOrName)) return false;
        var tokens = roleKeyOrName.Trim().ToLowerInvariant()
            .Split(new[] { '.', '-', '_', ' ', '(', ')' }, StringSplitOptions.RemoveEmptyEntries);
        foreach (var token in tokens)
        {
            if (token is "accountant" or "accounting")
            {
                return true;
            }
        }
        return false;
    }

    /// <summary>
    /// Checks whether a role key or display name indicates a Chief of EOD / Division Chief / Supervisor role.
    /// </summary>
    public static bool IsChiefEodRole(string? roleKeyOrName)
    {
        if (string.IsNullOrWhiteSpace(roleKeyOrName)) return false;
        var trimmed = roleKeyOrName.Trim().ToLowerInvariant();
        var normalized = trimmed.Replace("-", "").Replace("_", "").Replace(" ", "");
        if (normalized.Contains("chiefeod") || normalized.Contains("chiefofeod"))
        {
            return true;
        }
        var tokens = trimmed.Split(new[] { '.', '-', '_', ' ', '(', ')', ',' }, StringSplitOptions.RemoveEmptyEntries);
        foreach (var token in tokens)
        {
            if (token is "chief" or "chiefeod" or "supervisor")
            {
                return true;
            }
        }
        return false;
    }

    /// <summary>
    /// Checks whether a role key or display name indicates a Regional Director role.
    /// </summary>
    public static bool IsRegionalDirectorRole(string? roleKeyOrName)
    {
        if (string.IsNullOrWhiteSpace(roleKeyOrName)) return false;
        var trimmed = roleKeyOrName.Trim().ToLowerInvariant();
        var normalized = trimmed.Replace("-", "").Replace("_", "").Replace(" ", "");
        if (normalized.Contains("regionaldirector"))
        {
            return true;
        }
        var tokens = trimmed.Split(new[] { '.', '-', '_', ' ', '(', ')', ',' }, StringSplitOptions.RemoveEmptyEntries);
        foreach (var token in tokens)
        {
            if (token is "director" or "regionaldirector" or "rd")
            {
                return true;
            }
        }
        return false;
    }

    /// <summary>
    /// Checks whether a role key or display name indicates a Legal / Hearing Officer role.
    /// </summary>
    public static bool IsLegalRole(string? roleKeyOrName)
    {
        if (string.IsNullOrWhiteSpace(roleKeyOrName)) return false;
        var trimmed = roleKeyOrName.Trim().ToLowerInvariant();
        if (trimmed.Contains("hearing officer", StringComparison.Ordinal)) return true;
        var tokens = trimmed.Split(new[] { '.', '-', '_', ' ', '(', ')', ',' }, StringSplitOptions.RemoveEmptyEntries);
        foreach (var token in tokens)
        {
            if (token is "legal" or "legalofficer" or "attorney" or "lawyer")
            {
                return true;
            }
        }
        return false;
    }

    /// <summary>
    /// Checks whether a role key or display name indicates Head of Licensing / Licensing Chief.
    /// </summary>
    public static bool IsHeadOfLicensingRole(string? roleKeyOrName)
    {
        if (string.IsNullOrWhiteSpace(roleKeyOrName)) return false;
        var trimmed = roleKeyOrName.Trim().ToLowerInvariant();
        var normalized = trimmed.Replace("-", "").Replace("_", "").Replace(" ", "");
        return normalized.Contains("headoflicensing") ||
               normalized.Contains("licensinghead") ||
               normalized.Contains("licensingchief") ||
               normalized.Contains("chiefoflicensing") ||
               (trimmed.Contains("head", StringComparison.Ordinal) && trimmed.Contains("licensing", StringComparison.Ordinal));
    }

    /// <summary>
    /// Regional-level leadership/specialist roles (RD, CEOD, Head of Licensing, Legal, Admins)
    /// operate across all field offices within their assigned region (Row 99).
    /// </summary>
    public static bool HasRegionWideFieldOfficeAccess(string? roleKeyOrName)
    {
        return IsAdministrativeRole(roleKeyOrName) ||
               IsRegionalDirectorRole(roleKeyOrName) ||
               IsChiefEodRole(roleKeyOrName) ||
               IsHeadOfLicensingRole(roleKeyOrName) ||
               IsLegalRole(roleKeyOrName);
    }
}
