using System;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;

namespace EDGE.Domain.Helpers;

/// <summary>
/// Deterministic normalizer, validator, and collision-free generator for Form Builder field keys.
/// Canonical format: lowercase snake_case matching ^[a-z][a-z0-9_]{0,99}$ (max 100 chars).
/// </summary>
public static partial class FieldKeyHelper
{
    public const int MaxLength = 100;
    private const int BaseMaxLength = 90;

    [GeneratedRegex(@"^[a-z][a-z0-9_]{0,99}$", RegexOptions.CultureInvariant)]
    private static partial Regex ValidKeyRegex();

    [GeneratedRegex(@"[^a-z0-9]+", RegexOptions.CultureInvariant)]
    private static partial Regex NonAlnumRegex();

    public static bool IsValid(string? key)
    {
        if (string.IsNullOrWhiteSpace(key))
        {
            return false;
        }

        return ValidKeyRegex().IsMatch(key.Trim());
    }

    /// <summary>
    /// Deterministically converts camelCase, PascalCase, labels, or arbitrary strings into lowercase snake_case.
    /// Guarantees a valid key matching ^[a-z][a-z0-9_]{0,99}$ when non-empty input is provided.
    /// </summary>
    public static string Normalize(string? raw, string fallback = "field")
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return fallback;
        }

        var trimmed = raw.Trim();
        var sb = new StringBuilder(trimmed.Length + 16);

        for (int i = 0; i < trimmed.Length; i++)
        {
            char c = trimmed[i];
            if (char.IsUpper(c))
            {
                if (i > 0)
                {
                    char prev = trimmed[i - 1];
                    bool prevIsLowerOrDigit = char.IsLower(prev) || char.IsDigit(prev);
                    bool nextIsLower = i + 1 < trimmed.Length && char.IsLower(trimmed[i + 1]);
                    if (prevIsLowerOrDigit || (char.IsUpper(prev) && nextIsLower))
                    {
                        sb.Append('_');
                    }
                }
                sb.Append(char.ToLowerInvariant(c));
            }
            else
            {
                sb.Append(char.ToLowerInvariant(c));
            }
        }

        var slug = NonAlnumRegex().Replace(sb.ToString(), "_").Trim('_');
        if (string.IsNullOrEmpty(slug))
        {
            return fallback;
        }

        if (char.IsDigit(slug[0]))
        {
            slug = "f_" + slug;
        }

        if (slug.Length > MaxLength)
        {
            slug = slug[..MaxLength].TrimEnd('_');
            if (string.IsNullOrEmpty(slug))
            {
                return fallback;
            }
        }

        return slug;
    }

    /// <summary>
    /// Deterministically generates a unique FieldKey that does not conflict with any key in <paramref name="usedKeys"/>.
    /// Priority:
    /// 1. Normalized preferredKeyOrLabel (e.g., "station_class")
    /// 2. If taken and sectionKey is provided, "{normalizedSection}_{normalizedBase}" (e.g., "transmitter_station_class")
    /// 3. Deterministic numeric suffix "{base}_2", "{base}_3", ...
    /// Note: The returned key is automatically added to <paramref name="usedKeys"/>.
    /// </summary>
    public static string GenerateUnique(
        string? preferredKeyOrLabel,
        string? sectionKey,
        ISet<string> usedKeys,
        string fallback = "field")
    {
        var baseKey = Normalize(preferredKeyOrLabel, fallback);
        if (baseKey.Length > BaseMaxLength)
        {
            baseKey = baseKey[..BaseMaxLength].TrimEnd('_');
            if (string.IsNullOrEmpty(baseKey)) baseKey = fallback;
        }

        if (usedKeys.Add(baseKey))
        {
            return baseKey;
        }

        if (!string.IsNullOrWhiteSpace(sectionKey))
        {
            var secSlug = Normalize(sectionKey, string.Empty);
            if (!string.IsNullOrEmpty(secSlug) &&
                !baseKey.StartsWith(secSlug + "_", StringComparison.OrdinalIgnoreCase))
            {
                var scoped = $"{secSlug}_{baseKey}";
                if (scoped.Length > BaseMaxLength)
                {
                    scoped = scoped[..BaseMaxLength].TrimEnd('_');
                }
                if (!string.IsNullOrEmpty(scoped) && usedKeys.Add(scoped))
                {
                    return scoped;
                }
            }
        }

        int counter = 2;
        while (true)
        {
            var suffix = $"_{counter}";
            var maxPrefixLen = MaxLength - suffix.Length;
            var prefix = baseKey.Length > maxPrefixLen ? baseKey[..maxPrefixLen].TrimEnd('_') : baseKey;
            if (string.IsNullOrEmpty(prefix)) prefix = fallback;
            var candidate = prefix + suffix;
            if (usedKeys.Add(candidate))
            {
                return candidate;
            }
            counter++;
        }
    }
}
