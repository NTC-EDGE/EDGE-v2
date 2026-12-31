using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using Microsoft.Extensions.Logging;
using EDGE.Application.Common.Exceptions;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Users.Commands.AdminCreateUser;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;

namespace EDGE.Application.Users.Commands.ChangeUserEmail;

public class AdminChangeUserEmailCommandHandler : IRequestHandler<AdminChangeUserEmailCommand, ChangeUserEmailResultDto?>
{
    private readonly IUserRepository _userRepository;
    private readonly IClerkUserService _clerkUserService;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ILogger<AdminChangeUserEmailCommandHandler> _logger;
    private readonly ITenantContextService? _tenantContextService;
    private readonly ITenantMemberRepository? _tenantMemberRepository;
    private readonly IEmailService? _emailService;

    public AdminChangeUserEmailCommandHandler(
        IUserRepository userRepository,
        IClerkUserService clerkUserService,
        IUnitOfWork unitOfWork,
        ILogger<AdminChangeUserEmailCommandHandler> logger,
        ITenantContextService? tenantContextService = null,
        ITenantMemberRepository? tenantMemberRepository = null,
        IEmailService? emailService = null)
    {
        _userRepository = userRepository;
        _clerkUserService = clerkUserService;
        _unitOfWork = unitOfWork;
        _logger = logger;
        _tenantContextService = tenantContextService;
        _tenantMemberRepository = tenantMemberRepository;
        _emailService = emailService;
    }

    public async Task<ChangeUserEmailResultDto?> Handle(AdminChangeUserEmailCommand request, CancellationToken cancellationToken)
    {
        var user = await _userRepository.GetByIdAsync(request.Id, cancellationToken);
        if (user == null || user.IsDeleted)
        {
            return null;
        }

        // 0. Scope authorization guard: SuperAdmins can change any account; Regional Admins only non-SuperAdmins in their own active tenant
        if (_tenantContextService != null)
        {
            var isCallerSuperAdmin = await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);
            if (!isCallerSuperAdmin)
            {
                if (user.IsSuperAdmin || AdministrativeIdentityPolicy.IsSuperAdminEmail(user.Email))
                {
                    throw new UnauthorizedAccessException("Only System Administrators can change the login email of a System Administrator account.");
                }

                if (_tenantMemberRepository != null)
                {
                    var callerTenantIds = await _tenantContextService.GetUserActiveTenantIdsAsync(cancellationToken);
                    var targetMemberships = await _tenantMemberRepository.GetMembersByUserAsync(user.Id, cancellationToken);
                    var sharesActiveTenant = targetMemberships.Any(m => !m.IsDeleted && !m.IsVacant && callerTenantIds.Contains(m.TenantId));
                    if (!sharesActiveTenant)
                    {
                        throw new UnauthorizedAccessException("You can only change the login email of active staff members in your own regional office.");
                    }
                }
            }
        }

        var normalizedNewEmail = request.NewEmail.Trim().ToLowerInvariant();
        if (string.Equals(user.Email, normalizedNewEmail, StringComparison.OrdinalIgnoreCase))
        {
            return MapResult(user, passwordProvisioned: false, temporaryPassword: null, emailNotificationSent: false, "Login email is already set to this address.");
        }

        // 1. Verify uniqueness across active (non-deleted) local users
        var existingDbUser = await _userRepository.GetByEmailAsync(normalizedNewEmail, cancellationToken);
        if (existingDbUser != null && !existingDbUser.IsDeleted && existingDbUser.Id != user.Id)
        {
            _logger.LogWarning("Admin change user email rejected: Email '{Email}' already exists for another local user.", normalizedNewEmail);
            throw new InvalidOperationException($"An account with the email address '{normalizedNewEmail}' already exists.");
        }

        // 2. Verify uniqueness in external identity provider
        List<ClerkUserResponse> existingClerkUsers;
        try
        {
            existingClerkUsers = await _clerkUserService.GetUsersByEmailAsync(normalizedNewEmail);
        }
        catch (IdentityProviderException)
        {
            throw;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to verify email availability in identity provider for {Email}", normalizedNewEmail);
            throw new InvalidOperationException("Unable to verify email availability right now. Please try again later.");
        }

        if (existingClerkUsers.Any(u => !string.Equals(u.Id, user.AuthUserId, StringComparison.OrdinalIgnoreCase)))
        {
            _logger.LogWarning("Admin change user email rejected: Email '{Email}' already exists for another identity account.", normalizedNewEmail);
            throw new InvalidOperationException($"An account with the email address '{normalizedNewEmail}' already exists.");
        }

        var isTargetSuperAdmin = user.IsSuperAdmin || AdministrativeIdentityPolicy.IsSuperAdminEmail(user.Email);
        var passwordProvisioned = false;
        string? temporaryPassword = null;

        // 3. Synchronize verified primary email change in identity provider
        if (!string.IsNullOrWhiteSpace(user.AuthUserId) && user.AuthUserId.StartsWith("user_", StringComparison.Ordinal))
        {
            ClerkEmailUpdateResult? clerkResult;
            try
            {
                clerkResult = await _clerkUserService.UpdateUserPrimaryEmailAsync(user.AuthUserId, normalizedNewEmail);
            }
            catch (IdentityProviderException)
            {
                throw;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Failed to update primary email in identity provider for user {UserId} ({AuthUserId}) to {Email}", user.Id, user.AuthUserId, normalizedNewEmail);
                throw new InvalidOperationException("Failed to update login email right now. Please try again later.");
            }

            // Preserve SuperAdmin metadata in Clerk when changing a root/superadmin email so access is never lost
            if (isTargetSuperAdmin)
            {
                try
                {
                    await _clerkUserService.UpdateUserMetadataAsync(user.AuthUserId, new UserMetadataPayload
                    {
                        PublicMetadata = new { is_super_admin = true, role = SystemRoles.SuperAdmin }
                    });
                }
                catch (Exception metaEx)
                {
                    _logger.LogWarning(metaEx, "Failed to sync SuperAdmin metadata for {AuthUserId} during email change.", user.AuthUserId);
                }
            }

            // Safeguard Google/OAuth-only accounts (no password enabled): provision a password so they can log in immediately with the new email
            var hasPasswordEnabled = clerkResult?.PasswordEnabled ?? true;
            if (!hasPasswordEnabled || !string.IsNullOrWhiteSpace(request.NewPassword))
            {
                var passwordToSet = !string.IsNullOrWhiteSpace(request.NewPassword)
                    ? request.NewPassword.Trim()
                    : AdminCreateUserCommandHandler.GenerateSecureTemporaryPassword();

                var updated = await _clerkUserService.UpdateUserAsync(user.AuthUserId, new UpdateClerkUserPayload
                {
                    Password = passwordToSet,
                    SkipPasswordChecks = true
                });

                if (updated != null)
                {
                    passwordProvisioned = true;
                    temporaryPassword = string.IsNullOrWhiteSpace(request.NewPassword) ? passwordToSet : null;
                }
            }
        }

        // 4. Update local user email & preserve SuperAdmin DB flag
        var previousEmail = user.Email;
        user.Email = normalizedNewEmail;
        if (isTargetSuperAdmin && !user.IsSuperAdmin)
        {
            user.IsSuperAdmin = true;
        }
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        // 5. Best-effort confirmation email to the new login email
        var emailNotificationSent = false;
        if (_emailService != null)
        {
            try
            {
                var fullName = user.GetFullName();
                var safeName = WebUtility.HtmlEncode(string.IsNullOrWhiteSpace(fullName) ? normalizedNewEmail : fullName);
                var safeNewEmail = WebUtility.HtmlEncode(normalizedNewEmail);
                var pwdSection = !string.IsNullOrWhiteSpace(temporaryPassword)
                    ? $"<p style=\"margin:12px 0;padding:12px 14px;background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;font-family:monospace;font-size:14px;\"><strong>New Login Email:</strong> {safeNewEmail}<br/><strong>Temporary Password:</strong> {WebUtility.HtmlEncode(temporaryPassword)}</p><p style=\"color:#475569;font-size:13px;\">Because your account previously signed in with Google/OAuth without a password, a temporary password was created so you can sign in immediately with your new email.</p>"
                    : $"<p style=\"margin:12px 0;padding:12px 14px;background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;font-family:monospace;font-size:14px;\"><strong>New Login Email:</strong> {safeNewEmail}</p><p style=\"color:#475569;font-size:13px;\">You can continue signing in using your existing password (or use Forgot Password anytime).</p>";

                var htmlBody = $@"<div style=""font-family:Inter,Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;color:#0F172A;line-height:1.55;"">
  <h2 style=""margin:0 0 8px;color:#1E3A8A;"">Login Email Updated</h2>
  <p>Hello <strong>{safeName}</strong>,</p>
  <p>Your NTC EDGE login email has been updated from <strong>{WebUtility.HtmlEncode(previousEmail)}</strong> to <strong>{safeNewEmail}</strong>. All your existing applications, roles, and records remain linked to your account.</p>
  {pwdSection}
</div>";

                var dispatch = await _emailService.SendEmailWithDiagnosticsAsync(
                    normalizedNewEmail,
                    fullName,
                    "NTC EDGE — Your Login Email Has Been Updated",
                    htmlBody,
                    overrides: null,
                    cancellationToken: cancellationToken);
                emailNotificationSent = dispatch != null && dispatch.Succeeded && !dispatch.Simulated;
            }
            catch (Exception mailEx)
            {
                _logger.LogWarning(mailEx, "Best-effort email change notification failed for {Email}.", normalizedNewEmail);
            }
        }

        _logger.LogInformation("Successfully changed login email from {OldEmail} to {NewEmail} for user {UserId}", previousEmail, normalizedNewEmail, user.Id);
        return MapResult(
            user,
            passwordProvisioned,
            temporaryPassword,
            emailNotificationSent,
            passwordProvisioned
                ? "Login email updated and temporary password generated for passwordless account."
                : "Login email updated successfully.");
    }

    private static ChangeUserEmailResultDto MapResult(
        User user,
        bool passwordProvisioned,
        string? temporaryPassword,
        bool emailNotificationSent,
        string message) => new()
    {
        Id = user.Id,
        AuthUserId = user.AuthUserId,
        Email = user.Email,
        FirstName = user.FirstName,
        LastName = user.LastName,
        IsSuperAdmin = user.IsSuperAdmin,
        PasswordProvisioned = passwordProvisioned,
        TemporaryPassword = temporaryPassword,
        EmailNotificationSent = emailNotificationSent,
        Message = message
    };
}
