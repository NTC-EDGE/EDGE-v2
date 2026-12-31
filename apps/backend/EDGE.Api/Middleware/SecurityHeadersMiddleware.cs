using System;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Hosting;

namespace EDGE.Api.Middleware;

/// <summary>
/// Appends hardened HTTP security response headers to all API responses to mitigate
/// MIME sniffing, clickjacking, referrer leakage, and transport downgrade attacks.
/// </summary>
public sealed class SecurityHeadersMiddleware
{
    private readonly RequestDelegate _next;
    private readonly IHostEnvironment _environment;

    public SecurityHeadersMiddleware(RequestDelegate next, IHostEnvironment environment)
    {
        _next = next;
        _environment = environment;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        context.Response.OnStarting(() =>
        {
            var headers = context.Response.Headers;

            if (!headers.ContainsKey("X-Content-Type-Options"))
            {
                headers["X-Content-Type-Options"] = "nosniff";
            }

            if (!headers.ContainsKey("Referrer-Policy"))
            {
                headers["Referrer-Policy"] = "no-referrer";
            }

            if (!headers.ContainsKey("Permissions-Policy"))
            {
                headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=()";
            }

            if (!headers.ContainsKey("X-Permitted-Cross-Domain-Policies"))
            {
                headers["X-Permitted-Cross-Domain-Policies"] = "none";
            }

            if (!headers.ContainsKey("X-Frame-Options"))
            {
                var isPrintPath = context.Request.Path.Value?.Contains("/print", StringComparison.OrdinalIgnoreCase) == true;
                headers["X-Frame-Options"] = isPrintPath ? "SAMEORIGIN" : "DENY";
            }

            var isHttps = context.Request.IsHttps ||
                string.Equals(context.Request.Headers["X-Forwarded-Proto"].ToString(), "https", StringComparison.OrdinalIgnoreCase);

            if (!_environment.IsDevelopment() && isHttps && !headers.ContainsKey("Strict-Transport-Security"))
            {
                headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains; preload";
            }

            return Task.CompletedTask;
        });

        await _next(context);
    }
}
