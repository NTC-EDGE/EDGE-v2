using System;
using System.Text.RegularExpressions;

namespace EDGE.Api.Middleware;

/// <summary>
/// Ensures HTTP error payloads returned to clients never expose internal
/// provider names (e.g. Clerk, Cloudflare R2, Npgsql), configuration keys,
/// C# parameter names, or framework exception details.
/// </summary>
public static partial class ErrorMessageSanitizer
{
    private const string DefaultFallback = "The request could not be completed. Please try again later.";

    private static readonly string[] ConfidentialMarkers =
    {
        "cloudflare r2",
        "masterencryptionkey",
        "connectionstrings",
        "defaultconnection",
        "usersecrets",
        "user secrets",
        "appsettings",
        "email:enabled",
        "system.text.json",
        "jsonexception",
        "nullreferenceexception",
        "invalidoperationexception",
        "argumentnullexception",
        "argumentoutofrangeexception",
        "dbupdateexception",
        "httprequestexception",
        "smtpexception",
        "smtpclient",
        "socketexception",
        "sqlexception",
        "npgsql",
        "postgresql",
        "svix",
        "hangfire",
        "itext7",
        "questpdf",
        "failed to deserialize",
        "failed to read parameter",
        "request body as json",
        "sequence contains no",
        "sequence contains more than one",
        "stack trace",
        "pk_test_",
        "pk_live_",
        "sk_test_",
        "sk_live_",
        "__clerk",
        "clerk_trace",
        "clerk.accounts"
    };

    [GeneratedRegex(@"\s*\(Parameter\s+'[^']+'\)\s*$", RegexOptions.IgnoreCase)]
    private static partial Regex ParameterSuffixRegex();

    [GeneratedRegex(@"(?:\bclerk\s*(?:api|auth|jwt|sdk|error|user|users|session|create|get|update|change|requires|publishable|invitation|instance|backend|webhook|id)\b|\b(?:in|from|via|by)\s+clerk\b|\bclerk:)", RegexOptions.IgnoreCase)]
    private static partial Regex ClerkProviderRegex();

    public static bool ContainsConfidentialDetail(string? message)
    {
        if (string.IsNullOrWhiteSpace(message))
        {
            return false;
        }

        if (ClerkProviderRegex().IsMatch(message))
        {
            return true;
        }

        foreach (var marker in ConfidentialMarkers)
        {
            if (message.Contains(marker, StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
        }

        return message.Contains("\n   at ", StringComparison.Ordinal);
    }

    public static string SanitizeForClient(string? rawMessage, string fallback = DefaultFallback)
    {
        var safeFallback = string.IsNullOrWhiteSpace(fallback) ? DefaultFallback : fallback.Trim();
        if (string.IsNullOrWhiteSpace(rawMessage))
        {
            return safeFallback;
        }

        var cleaned = ParameterSuffixRegex().Replace(rawMessage.Trim(), string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(cleaned))
        {
            return safeFallback;
        }

        if (ContainsConfidentialDetail(cleaned))
        {
            return safeFallback;
        }

        return cleaned;
    }
}
