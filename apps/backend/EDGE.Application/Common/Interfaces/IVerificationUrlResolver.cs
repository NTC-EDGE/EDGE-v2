using System;
using System.Threading;
using System.Threading.Tasks;

namespace EDGE.Application.Common.Interfaces;

public interface IVerificationUrlResolver
{
    string GetClientPortalBaseUrl();
    Task<string> GetClientPortalBaseUrlAsync(CancellationToken cancellationToken = default);
    string BuildVerificationUrl(string verificationCode);
    void InvalidateCache();
}

public static class VerificationCodeParser
{
    /// <summary>
    /// Extracts a normalized verification code from raw codes (NTC-VERIFY-..., NTC-OR-..., etc.),
    /// full clickable verification URLs (https://.../verify?code=...), or path-based URLs (/verify/...).
    /// </summary>
    public static string ExtractNormalizedCode(string? rawInput)
    {
        if (string.IsNullOrWhiteSpace(rawInput))
        {
            return string.Empty;
        }

        var trimmed = rawInput.Trim();

        // 1. Handle full URLs or query strings (?code=...)
        if (Uri.TryCreate(trimmed, UriKind.Absolute, out var absoluteUri) &&
            (absoluteUri.Scheme.Equals("http", StringComparison.OrdinalIgnoreCase) ||
             absoluteUri.Scheme.Equals("https", StringComparison.OrdinalIgnoreCase)))
        {
            var fromQuery = ExtractCodeFromQueryString(absoluteUri.Query);
            if (!string.IsNullOrWhiteSpace(fromQuery))
            {
                return fromQuery.Trim();
            }

            // Fallback: /verify/{code}
            var segments = absoluteUri.AbsolutePath.Split('/', StringSplitOptions.RemoveEmptyEntries);
            if (segments.Length >= 2 &&
                string.Equals(segments[^2], "verify", StringComparison.OrdinalIgnoreCase))
            {
                return Uri.UnescapeDataString(segments[^1]).Trim();
            }
        }
        else if (trimmed.Contains("code=", StringComparison.OrdinalIgnoreCase))
        {
            var qIndex = trimmed.IndexOf('?');
            var queryPart = qIndex >= 0 ? trimmed[qIndex..] : "?" + trimmed;
            var fromQuery = ExtractCodeFromQueryString(queryPart);
            if (!string.IsNullOrWhiteSpace(fromQuery))
            {
                return fromQuery.Trim();
            }
        }

        return trimmed;
    }

    private static string? ExtractCodeFromQueryString(string? query)
    {
        if (string.IsNullOrWhiteSpace(query))
        {
            return null;
        }

        var trimmedQuery = query.TrimStart('?');
        var pairs = trimmedQuery.Split('&', StringSplitOptions.RemoveEmptyEntries);
        string[] candidateKeys = ["code", "qr", "qrCode", "verificationCode", "verify", "token", "ref"];

        foreach (var pair in pairs)
        {
            var eqIdx = pair.IndexOf('=');
            if (eqIdx <= 0) continue;

            var key = Uri.UnescapeDataString(pair[..eqIdx]).Trim();
            var value = Uri.UnescapeDataString(pair[(eqIdx + 1)..]).Trim();
            if (string.IsNullOrWhiteSpace(value)) continue;

            foreach (var candidate in candidateKeys)
            {
                if (string.Equals(key, candidate, StringComparison.OrdinalIgnoreCase))
                {
                    return value;
                }
            }
        }

        return null;
    }
}
