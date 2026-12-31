using System;
using MediatR;

namespace EDGE.Application.Users.Commands.ChangeUserPassword;

/// <summary>
/// Write-only command allowing an authorized administrator to set a new password
/// for a user account without ever viewing the existing password.
/// </summary>
public record AdminChangeUserPasswordCommand(
    Guid Id,
    string NewPassword,
    string ConfirmPassword,
    bool SignOutOtherSessions = true
) : IRequest<AdminChangeUserPasswordResultDto?>;

/// <summary>
/// Write-only response confirming password update. Never returns any password value.
/// </summary>
public record AdminChangeUserPasswordResultDto
{
    public Guid UserId { get; init; }
    public string Email { get; init; } = string.Empty;
    public string FullName { get; init; } = string.Empty;
    public bool PasswordUpdated { get; init; }
    public bool SessionsRevoked { get; init; }
    public bool IdentityAccountProvisioned { get; init; }
    public string Message { get; init; } = string.Empty;
}
