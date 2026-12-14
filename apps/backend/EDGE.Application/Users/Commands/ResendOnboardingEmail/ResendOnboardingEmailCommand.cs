using System;
using MediatR;

namespace EDGE.Application.Users.Commands.ResendOnboardingEmail;

public record ResendOnboardingEmailCommand(
    Guid UserId,
    Guid? TenantId = null,
    bool ResetTemporaryPassword = true,
    string? RedirectUrl = null,
    string? RequestOrigin = null
) : IRequest<ResendOnboardingEmailResultDto>;

public class ResendOnboardingEmailResultDto
{
    public Guid UserId { get; set; }
    public string Email { get; set; } = string.Empty;
    public bool Succeeded { get; set; }
    public bool Simulated { get; set; }
    public string Message { get; set; } = string.Empty;
    public string? ErrorDetail { get; set; }
    public string? TemporaryPassword { get; set; }
    public string? ResolvedRedirectUrl { get; set; }
}
