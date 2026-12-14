using System;

namespace EDGE.Application.SystemConfigs;

public static class SystemConfigSecrets
{
    public const string MaskedPlaceholder = "********";
    public const string AuditRedactedValue = "[REDACTED]";

    public static bool IsSensitiveKey(string? key)
    {
        if (string.IsNullOrWhiteSpace(key))
        {
            return false;
        }

        return key.Contains("PASSWORD", StringComparison.OrdinalIgnoreCase) ||
               key.Contains("SECRET", StringComparison.OrdinalIgnoreCase) ||
               key.Contains("API_KEY", StringComparison.OrdinalIgnoreCase) ||
               key.Contains("PRIVATE_KEY", StringComparison.OrdinalIgnoreCase);
    }

    public static bool IsMaskedPlaceholder(string? value)
    {
        return string.Equals(value?.Trim(), MaskedPlaceholder, StringComparison.Ordinal);
    }

    public static string MaskIfSensitive(string? key, string? value)
    {
        if (!IsSensitiveKey(key))
        {
            return value ?? string.Empty;
        }

        return string.IsNullOrEmpty(value) ? string.Empty : MaskedPlaceholder;
    }
}
