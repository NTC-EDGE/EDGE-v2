using System;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Application.Common.Interfaces;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace EDGE.Infrastructure.Printing.Services;

public sealed class VerificationUrlResolver : IVerificationUrlResolver
{
    private const string CacheKey = "EDGE:VerificationClientPortalBaseUrl:v1";
    private const string DefaultClientPortalUrl = "http://localhost:8081";
    private static readonly TimeSpan CacheDuration = TimeSpan.FromMinutes(10);

    private readonly IServiceScopeFactory _scopeFactory;
    private readonly IMemoryCache _memoryCache;
    private readonly ILogger<VerificationUrlResolver> _logger;

    public VerificationUrlResolver(
        IServiceScopeFactory scopeFactory,
        IMemoryCache memoryCache,
        ILogger<VerificationUrlResolver> logger)
    {
        _scopeFactory = scopeFactory;
        _memoryCache = memoryCache;
        _logger = logger;
    }

    public string GetClientPortalBaseUrl()
    {
        if (_memoryCache.TryGetValue<string>(CacheKey, out var cached) && !string.IsNullOrWhiteSpace(cached))
        {
            return cached;
        }

        try
        {
            return Task.Run(() => GetClientPortalBaseUrlAsync(CancellationToken.None)).GetAwaiter().GetResult();
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Failed to synchronously resolve CLIENT_PORTAL_BASE_URL. Using default.");
            return DefaultClientPortalUrl;
        }
    }

    public async Task<string> GetClientPortalBaseUrlAsync(CancellationToken cancellationToken = default)
    {
        if (_memoryCache.TryGetValue<string>(CacheKey, out var cached) && !string.IsNullOrWhiteSpace(cached))
        {
            return cached;
        }

        try
        {
            using var scope = _scopeFactory.CreateScope();
            var repo = scope.ServiceProvider.GetRequiredService<ISystemConfigRepository>();
            var cfg = await repo.GetByKeyAsync("CLIENT_PORTAL_BASE_URL", cancellationToken);
            var resolved = NormalizeBaseUrl(cfg?.Value) ?? DefaultClientPortalUrl;
            _memoryCache.Set(CacheKey, resolved, CacheDuration);
            return resolved;
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Failed to read CLIENT_PORTAL_BASE_URL from database. Using default.");
            return DefaultClientPortalUrl;
        }
    }

    public string BuildVerificationUrl(string verificationCode)
    {
        var cleanCode = (verificationCode ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(cleanCode))
        {
            return string.Empty;
        }

        var baseUrl = GetClientPortalBaseUrl();
        return BuildVerificationUrlFromBase(cleanCode, baseUrl);
    }

    public static string BuildVerificationUrlFromBase(string verificationCode, string? baseUrl)
    {
        var cleanCode = (verificationCode ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(cleanCode))
        {
            return string.Empty;
        }

        var normalized = NormalizeBaseUrl(baseUrl);
        if (string.IsNullOrWhiteSpace(normalized))
        {
            return cleanCode;
        }

        return $"{normalized}/verify?code={Uri.EscapeDataString(cleanCode)}";
    }

    public void InvalidateCache()
    {
        _memoryCache.Remove(CacheKey);
    }

    private static string? NormalizeBaseUrl(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return null;
        }

        var trimmed = raw.Trim().TrimEnd('/');
        if (Uri.TryCreate(trimmed, UriKind.Absolute, out var uri) &&
            (uri.Scheme.Equals("http", StringComparison.OrdinalIgnoreCase) ||
             uri.Scheme.Equals("https", StringComparison.OrdinalIgnoreCase)))
        {
            return trimmed;
        }

        return null;
    }
}
