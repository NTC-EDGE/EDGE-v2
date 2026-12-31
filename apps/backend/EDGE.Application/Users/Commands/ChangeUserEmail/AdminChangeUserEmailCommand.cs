using System;
using MediatR;

namespace EDGE.Application.Users.Commands.ChangeUserEmail;

public record AdminChangeUserEmailCommand(
    Guid Id,
    string NewEmail,
    string? NewPassword = null
) : IRequest<ChangeUserEmailResultDto?>;

public sealed class ChangeUserEmailResultDto
{
    public Guid Id { get; set; }
    public string AuthUserId { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public bool IsSuperAdmin { get; set; }
    public bool PasswordProvisioned { get; set; }
    public string? TemporaryPassword { get; set; }
    public bool EmailNotificationSent { get; set; }
    public string Message { get; set; } = string.Empty;
}
