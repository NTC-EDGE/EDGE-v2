using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Api.Services;
using EDGE.Application.Common.Models;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace EDGE.Api.Middleware;

public sealed class EdgeRequestGuardOptions
{
    public const string SectionName = "Security:EdgeGuard";

    /// <summary>Enables or disables the edge request guard middleware.</summary>
    public bool Enabled { get; set; } = true;

    /// <summary>Blocks automated exploit/scanner paths (e.g. /.env, /.git, /wp-admin, traversal) before routing.</summary>
    public bool BlockExploitProbes { get; set; } = true;

    /// <summary>Optional header name injected by Cloudflare Transform Rules / reverse proxy to prevent direct-to-origin IP bypass.</summary>
    public string OriginVerifyHeader { get; set; } = "X-Edge-Origin-Verify";

    /// <summary>Optional secret value expected in <see cref="OriginVerifyHeader"/> (configured via environment variables or User Secrets).</summary>
    public string? OriginVerifySecret { get; set; }

    /// <summary>Optional static IP denylist blocked before reaching auth or application handlers.</summary>
    public string[] BlockedIps { get; set; } = Array.Empty<string>();

    /// <summary>Temporarily blocks client IPs that trigger repeated 401/403/429 bursts.</summary>
    public bool EnableStrikeAutoBan { get; set; } = true;

    /// <summary>Number of 401/403/429 responses within <see cref="StrikeWindowSeconds"/> before temporary IP block.</summary>
    public int StrikeThreshold { get; set; } = 30;

    /// <summary>Sliding strike counting window in seconds.</summary>
    public int StrikeWindowSeconds { get; set; } = 60;

    /// <summary>Duration of temporary IP block in minutes once threshold is exceeded.</summary>
    public int BanDurationMinutes { get; set; } = 15;
}

/// <summary>
/// Edge-layer request guard that drops exploit scanners, blocked IPs, unauthorized direct-origin requests,
/// and repeated unauthorized-probe bursts before they touch authentication, MediatR, or database resources.
/// </summary>
public sealed class EdgeRequestGuardMiddleware
{
    private static readonly string[] BlockedPathPrefixes =
    {
        "/.env",
        "/.git",
        "/.svn",
        "/.hg",
        "/.htaccess",
        "/.htpasswd",
        "/.aws",
        "/.ssh",
        "/.well-known/security.txt.bak",
        "/wp-admin",
        "/wp-login",
        "/wp-content",
        "/wp-includes",
        "/xmlrpc.php",
        "/phpmyadmin",
        "/pma",
        "/adminer",
        "/cgi-bin",
        "/actuator",
        "/vendor/phpunit",
        "/boaform",
        "/server-status",
        "/web.config",
        "/appsettings.json",
        "/appsettings.production.json",
        "/secrets.json",
        "/backup.sql",
        "/dump.sql"
    };

    private static readonly string[] BlockedExtensions =
    {
        ".php",
        ".asp",
        ".aspx",
        ".jsp",
        ".cgi",
        ".env",
        ".sql",
        ".bak"
    };

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    private readonly RequestDelegate _next;
    private readonly IOptionsMonitor<EdgeRequestGuardOptions> _optionsMonitor;
    private readonly IHostEnvironment _environment;
    private readonly ILogger<EdgeRequestGuardMiddleware> _logger;
    private readonly TimeProvider _timeProvider;

    private readonly ConcurrentDictionary<string, StrikeState> _strikeTracker = new(StringComparer.OrdinalIgnoreCase);
    private int _requestCounter;

    public EdgeRequestGuardMiddleware(
        RequestDelegate next,
        IOptionsMonitor<EdgeRequestGuardOptions> optionsMonitor,
        IHostEnvironment environment,
        ILogger<EdgeRequestGuardMiddleware> logger,
        TimeProvider? timeProvider = null)
    {
        _next = next;
        _optionsMonitor = optionsMonitor;
        _environment = environment;
        _logger = logger;
        _timeProvider = timeProvider ?? TimeProvider.System;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        var options = _optionsMonitor.CurrentValue;
        if (!options.Enabled)
        {
            await _next(context);
            return;
        }

        // Allow CORS preflight requests to be evaluated by CORS middleware
        if (HttpMethods.IsOptions(context.Request.Method))
        {
            await _next(context);
            return;
        }

        var clientIp = RateLimitingConfiguration.ResolveClientIp(context);
        var now = _timeProvider.GetUtcNow();

        // 1. Optional origin secret header check (blocks direct-to-origin IP bypass when behind Cloudflare)
        if (!string.IsNullOrWhiteSpace(options.OriginVerifySecret) &&
            !string.Equals(context.Request.Path.Value, "/", StringComparison.Ordinal))
        {
            var headerName = string.IsNullOrWhiteSpace(options.OriginVerifyHeader)
                ? "X-Edge-Origin-Verify"
                : options.OriginVerifyHeader.Trim();
            var provided = context.Request.Headers[headerName].ToString();

            if (!FixedTimeEquals(provided, options.OriginVerifySecret))
            {
                _logger.LogWarning(
                    "EdgeRequestGuard blocked direct-origin request missing valid '{HeaderName}' from IP {ClientIp} on {Method} {Path}.",
                    headerName,
                    clientIp,
                    context.Request.Method,
                    context.Request.Path);

                await WriteForbiddenAsync(context, "Direct origin access is not permitted.");
                return;
            }
        }

        // 2. Static IP blocklist check
        if (options.BlockedIps is { Length: > 0 } && IsIpBlocked(clientIp, options.BlockedIps))
        {
            _logger.LogWarning(
                "EdgeRequestGuard rejected denylisted IP {ClientIp} on {Method} {Path}.",
                clientIp,
                context.Request.Method,
                context.Request.Path);

            await WriteForbiddenAsync(context, "Access denied.");
            return;
        }

        // 3. Automated exploit / scanner path probe blocking
        if (options.BlockExploitProbes && IsSuspiciousProbe(context.Request))
        {
            _logger.LogWarning(
                "EdgeRequestGuard blocked suspicious exploit probe from IP {ClientIp}: {Method} {Path}.",
                clientIp,
                context.Request.Method,
                context.Request.Path);

            RecordStrikeIfApplicable(clientIp, options, now, weight: 3);
            await WriteForbiddenAsync(context, "Request blocked by edge security policy.");
            return;
        }

        // 4. Temporary auto-ban check for abusive unauthorized-probe bursts
        if (options.EnableStrikeAutoBan &&
            !ShouldSkipStrikeTracking(clientIp) &&
            _strikeTracker.TryGetValue(clientIp, out var existingState) &&
            existingState.BannedUntil > now)
        {
            var retryAfterSeconds = Math.Max(1, (int)Math.Ceiling((existingState.BannedUntil - now).TotalSeconds));
            context.Response.Headers.RetryAfter = retryAfterSeconds.ToString(CultureInfo.InvariantCulture);

            _logger.LogWarning(
                "EdgeRequestGuard dropped request from temporarily banned IP {ClientIp} ({RetryAfter}s remaining) on {Method} {Path}.",
                clientIp,
                retryAfterSeconds,
                context.Request.Method,
                context.Request.Path);

            await WriteForbiddenAsync(context, $"Access temporarily blocked due to repeated unauthorized requests. Retry after {retryAfterSeconds} seconds.");
            return;
        }

        await _next(context);

        // 5. Track repeated 401/403/429 bursts strictly from unauthenticated callers
        //    so a signed-in admin/staff member (or shared regional office NAT IP) never gets
        //    IP-banned for 15 minutes due to a permission check (403) or rate-limit burst (429).
        var isAuthenticated = context.User?.Identity?.IsAuthenticated == true;
        if (options.EnableStrikeAutoBan &&
            !isAuthenticated &&
            !ShouldSkipStrikeTracking(clientIp) &&
            (context.Response.StatusCode == StatusCodes.Status401Unauthorized ||
             context.Response.StatusCode == StatusCodes.Status403Forbidden ||
             context.Response.StatusCode == StatusCodes.Status429TooManyRequests))
        {
            RecordStrikeIfApplicable(clientIp, options, _timeProvider.GetUtcNow(), weight: 1);
        }

        if (Interlocked.Increment(ref _requestCounter) % 512 == 0)
        {
            PruneStaleEntries(now, options);
        }
    }

    public static bool IsSuspiciousProbe(HttpRequest request)
    {
        var rawPath = request.Path.Value ?? string.Empty;
        var decodedPath = WebUtility.UrlDecode(rawPath);
        var rawQuery = request.QueryString.Value ?? string.Empty;
        var decodedQuery = WebUtility.UrlDecode(rawQuery);

        if (rawPath.Contains("..", StringComparison.Ordinal) ||
            decodedPath.Contains("..", StringComparison.Ordinal) ||
            rawPath.Contains('\0') ||
            decodedPath.Contains('\0') ||
            decodedQuery.Contains('\0'))
        {
            return true;
        }

        var normalized = decodedPath.Trim();
        if (string.IsNullOrEmpty(normalized))
        {
            return false;
        }

        foreach (var prefix in BlockedPathPrefixes)
        {
            if (normalized.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) ||
                normalized.Contains(prefix + "/", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
        }

        // Only check legacy script extensions outside API storage/document paths
        if (!normalized.StartsWith("/api/v2/", StringComparison.OrdinalIgnoreCase))
        {
            foreach (var ext in BlockedExtensions)
            {
                if (normalized.EndsWith(ext, StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }
            }
        }

        return false;
    }

    private bool ShouldSkipStrikeTracking(string clientIp)
    {
        if (string.IsNullOrWhiteSpace(clientIp) || string.Equals(clientIp, "unknown", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        if (_environment.IsDevelopment() &&
            IPAddress.TryParse(clientIp, out var parsed) &&
            IPAddress.IsLoopback(parsed))
        {
            return true;
        }

        return false;
    }

    private void RecordStrikeIfApplicable(string clientIp, EdgeRequestGuardOptions options, DateTimeOffset now, int weight)
    {
        if (ShouldSkipStrikeTracking(clientIp))
        {
            return;
        }

        var window = TimeSpan.FromSeconds(Math.Max(10, options.StrikeWindowSeconds));
        var threshold = Math.Max(3, options.StrikeThreshold);
        var banDuration = TimeSpan.FromMinutes(Math.Max(1, options.BanDurationMinutes));

        _strikeTracker.AddOrUpdate(
            clientIp,
            _ =>
            {
                var state = new StrikeState { WindowStart = now, Count = weight };
                if (state.Count >= threshold)
                {
                    state.BannedUntil = now.Add(banDuration);
                }
                return state;
            },
            (_, current) =>
            {
                lock (current)
                {
                    if (current.BannedUntil > now)
                    {
                        return current;
                    }

                    if (now - current.WindowStart > window)
                    {
                        current.WindowStart = now;
                        current.Count = weight;
                    }
                    else
                    {
                        current.Count += weight;
                    }

                    if (current.Count >= threshold)
                    {
                        current.BannedUntil = now.Add(banDuration);
                        current.Count = 0;
                        _logger.LogWarning(
                            "EdgeRequestGuard temporarily banned IP {ClientIp} for {Minutes} minutes after reaching {Threshold} unauthorized/blocked probes.",
                            clientIp,
                            banDuration.TotalMinutes,
                            threshold);
                    }

                    return current;
                }
            });
    }

    private void PruneStaleEntries(DateTimeOffset now, EdgeRequestGuardOptions options)
    {
        var window = TimeSpan.FromSeconds(Math.Max(10, options.StrikeWindowSeconds));
        foreach (var pair in _strikeTracker)
        {
            var state = pair.Value;
            if (state.BannedUntil <= now && now - state.WindowStart > window)
            {
                _strikeTracker.TryRemove(pair.Key, out _);
            }
        }
    }

    private static bool IsIpBlocked(string clientIp, string[] blockedIps)
    {
        if (string.IsNullOrWhiteSpace(clientIp))
        {
            return false;
        }

        return blockedIps.Any(blocked =>
            !string.IsNullOrWhiteSpace(blocked) &&
            string.Equals(blocked.Trim(), clientIp, StringComparison.OrdinalIgnoreCase));
    }

    private static bool FixedTimeEquals(string? left, string? right)
    {
        if (string.IsNullOrEmpty(left) || string.IsNullOrEmpty(right))
        {
            return false;
        }

        var leftBytes = Encoding.UTF8.GetBytes(left);
        var rightBytes = Encoding.UTF8.GetBytes(right);
        return leftBytes.Length == rightBytes.Length &&
               CryptographicOperations.FixedTimeEquals(leftBytes, rightBytes);
    }

    private static async Task WriteForbiddenAsync(HttpContext context, string message)
    {
        if (context.Response.HasStarted)
        {
            return;
        }

        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        context.Response.ContentType = "application/json";

        var payload = new ApiResponse<object>
        {
            Succeeded = false,
            Message = message,
            Errors = new Dictionary<string, string[]>
            {
                { "Security", new[] { message } }
            }
        };

        await context.Response.WriteAsync(JsonSerializer.Serialize(payload, JsonOptions));
    }

    private sealed class StrikeState
    {
        public DateTimeOffset WindowStart { get; set; }
        public int Count { get; set; }
        public DateTimeOffset BannedUntil { get; set; }
    }
}
