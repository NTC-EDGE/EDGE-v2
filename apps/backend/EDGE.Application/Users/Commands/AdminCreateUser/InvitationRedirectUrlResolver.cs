using System;

namespace EDGE.Application.Users.Commands.AdminCreateUser;

public static class InvitationRedirectUrlResolver
{
    public static bool IsValidHttpUrl(string? rawUrl)
    {
        if (string.IsNullOrWhiteSpace(rawUrl))
        {
            return false;
        }

        if (!Uri.TryCreate(rawUrl.Trim(), UriKind.Absolute, out var uri))
        {
            return false;
        }

        return (string.Equals(uri.Scheme, Uri.UriSchemeHttp, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase)) &&
               !string.IsNullOrWhiteSpace(uri.Host);
    }

    public static bool IsLocalhostUrl(string? rawUrl)
    {
        if (!IsValidHttpUrl(rawUrl) || !Uri.TryCreate(rawUrl!.Trim(), UriKind.Absolute, out var uri))
        {
            return false;
        }

        return uri.IsLoopback ||
               string.Equals(uri.Host, "localhost", StringComparison.OrdinalIgnoreCase) ||
               string.Equals(uri.Host, "127.0.0.1", StringComparison.OrdinalIgnoreCase) ||
               string.Equals(uri.Host, "0.0.0.0", StringComparison.OrdinalIgnoreCase) ||
               string.Equals(uri.Host, "::1", StringComparison.OrdinalIgnoreCase);
    }

    public static string? NormalizeOrigin(string? rawUrl)
    {
        if (!IsValidHttpUrl(rawUrl) || !Uri.TryCreate(rawUrl!.Trim(), UriKind.Absolute, out var uri))
        {
            return null;
        }

        return uri.GetLeftPart(UriPartial.Authority).TrimEnd('/');
    }

    public static string AppendPathIfRoot(string url, string defaultPath)
    {
        if (!Uri.TryCreate(url.Trim(), UriKind.Absolute, out var uri))
        {
            return url.Trim();
        }

        var normalizedDefaultPath = defaultPath.StartsWith('/') ? defaultPath : $"/{defaultPath}";
        if (string.IsNullOrEmpty(uri.AbsolutePath) || uri.AbsolutePath == "/")
        {
            return $"{uri.GetLeftPart(UriPartial.Authority).TrimEnd('/')}{normalizedDefaultPath}";
        }

        return url.Trim().TrimEnd('/');
    }

    public static string? ResolveRedirectUrl(
        string? explicitRedirectUrl,
        string? requestOrigin,
        string? configuredInternalPortalUrl,
        bool isSuperAdmin)
    {
        // 1. Explicit valid redirectUrl provided by caller
        if (IsValidHttpUrl(explicitRedirectUrl))
        {
            return explicitRedirectUrl!.Trim();
        }

        var normalizedRequestOrigin = NormalizeOrigin(requestOrigin);
        var validConfiguredInternalUrl = IsValidHttpUrl(configuredInternalPortalUrl)
            ? configuredInternalPortalUrl!.Trim()
            : null;

        // 2. For non-SuperAdmin regional staff, prefer configured INTERNAL_PORTAL_BASE_URL
        //    ONLY when it is not a seeded localhost URL while the request came from a deployed host.
        if (!isSuperAdmin && validConfiguredInternalUrl != null)
        {
            var configuredIsLocal = IsLocalhostUrl(validConfiguredInternalUrl);
            var requestIsNonLocal = normalizedRequestOrigin != null && !IsLocalhostUrl(normalizedRequestOrigin);

            if (!configuredIsLocal || !requestIsNonLocal)
            {
                return AppendPathIfRoot(validConfiguredInternalUrl, "/internal/login");
            }
        }

        // 3. Use the live request Origin where the invitation request was made
        if (normalizedRequestOrigin != null)
        {
            return isSuperAdmin
                ? $"{normalizedRequestOrigin}/sign-in"
                : normalizedRequestOrigin;
        }

        // 4. Fallback to configured INTERNAL_PORTAL_BASE_URL if available
        if (validConfiguredInternalUrl != null)
        {
            return AppendPathIfRoot(validConfiguredInternalUrl, "/internal/login");
        }

        // 5. Never hardcode http://localhost:8081 — let Clerk use its configured instance URL
        return null;
    }
}
