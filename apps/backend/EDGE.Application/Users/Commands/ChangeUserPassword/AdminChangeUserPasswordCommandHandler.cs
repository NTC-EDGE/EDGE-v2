using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using Microsoft.Extensions.Logging;
using EDGE.Application.Common.Exceptions;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Users.Commands.AdminCreateUser;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;

namespace EDGE.Application.Users.Commands.ChangeUserPassword;

public class AdminChangeUserPasswordCommandHandler
    : IRequestHandler<AdminChangeUserPasswordCommand, AdminChangeUserPasswordResultDto?>
{
    private readonly IUserRepository _userRepository;
    private readonly IClerkUserService _clerkUserService;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ILogger<AdminChangeUserPasswordCommandHandler> _logger;
    private readonly ICurrentUserService? _currentUserService;
    private readonly IUserAuthorizationService? _userAuthorizationService;
    private readonly ITenantContextService? _tenantContextService;
    private readonly ITenantMemberRepository? _tenantMemberRepository;
    private readonly IUserActivityService? _userActivityService;

    public AdminChangeUserPasswordCommandHandler(
        IUserRepository userRepository,
        IClerkUserService clerkUserService,
        IUnitOfWork unitOfWork,
        ILogger<AdminChangeUserPasswordCommandHandler> logger,
        ICurrentUserService? currentUserService = null,
        IUserAuthorizationService? userAuthorizationService = null,
        ITenantContextService? tenantContextService = null,
        ITenantMemberRepository? tenantMemberRepository = null,
        IUserActivityService? userActivityService = null)
    {
        _userRepository = userRepository;
        _clerkUserService = clerkUserService;
        _unitOfWork = unitOfWork;
        _logger = logger;
        _currentUserService = currentUserService;
        _userAuthorizationService = userAuthorizationService;
        _tenantContextService = tenantContextService;
        _tenantMemberRepository = tenantMemberRepository;
        _userActivityService = userActivityService;
    }

    public async Task<AdminChangeUserPasswordResultDto?> Handle(
        AdminChangeUserPasswordCommand request,
        CancellationToken cancellationToken)
    {
        // 1. Authorization guard
        var isCallerSuperAdmin = false;
        if (_userAuthorizationService != null)
        {
            isCallerSuperAdmin = await _userAuthorizationService.HasRoleAsync(SystemRoles.SuperAdmin, cancellationToken);
            var canUpdateUsers = isCallerSuperAdmin ||
                                 await _userAuthorizationService.HasPermissionAsync(Permissions.UpdateUsers, cancellationToken) ||
                                 await _userAuthorizationService.HasPermissionAsync(Permissions.ManageUsers, cancellationToken);
            if (!canUpdateUsers)
            {
                throw new UnauthorizedAccessException("You do not have permission to change user passwords.");
            }
        }
        else if (_tenantContextService != null)
        {
            isCallerSuperAdmin = await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);
        }

        var user = await _userRepository.GetByIdAsync(request.Id, cancellationToken);
        if (user == null || user.IsDeleted)
        {
            return null;
        }

        // 2. Block self-password override via admin endpoint
        if (_currentUserService != null)
        {
            var callerAuthId = _currentUserService.UserId?.Trim();
            var callerEmail = _currentUserService.Email?.Trim();
            if ((!string.IsNullOrWhiteSpace(callerAuthId) &&
                 string.Equals(callerAuthId, user.AuthUserId, StringComparison.OrdinalIgnoreCase)) ||
                (!string.IsNullOrWhiteSpace(callerEmail) &&
                 string.Equals(callerEmail, user.Email, StringComparison.OrdinalIgnoreCase)))
            {
                throw new InvalidOperationException("Use your own account settings to change your personal password.");
            }
        }

        // 3. Scope guard: SuperAdmins can reset any non-self account (client or internal);
        //    Regional Admins can only reset active staff members in their own regional office.
        if (!isCallerSuperAdmin)
        {
            if (user.IsSuperAdmin || AdministrativeIdentityPolicy.IsSuperAdminEmail(user.Email))
            {
                throw new UnauthorizedAccessException("Only System Administrators can change the password of a System Administrator account.");
            }

            if (_tenantContextService != null && _tenantMemberRepository != null)
            {
                var callerTenantIds = await _tenantContextService.GetUserActiveTenantIdsAsync(cancellationToken);
                var targetMemberships = await _tenantMemberRepository.GetMembersByUserAsync(user.Id, cancellationToken);
                var sharesActiveTenant = targetMemberships.Any(m => !m.IsDeleted && !m.IsVacant && callerTenantIds.Contains(m.TenantId));
                if (!sharesActiveTenant)
                {
                    throw new UnauthorizedAccessException("You can only change passwords for active staff members in your own regional office.");
                }
            }
        }

        var normalizedEmail = user.Email.Trim().ToLowerInvariant();
        var identityAccountProvisioned = false;
        var resolvedClerkUserId = user.AuthUserId?.Trim() ?? string.Empty;

        // 4. Update password in Clerk, or recover/provision if the user's signup/invite email never completed
        if (!string.IsNullOrWhiteSpace(resolvedClerkUserId) &&
            resolvedClerkUserId.StartsWith("user_", StringComparison.Ordinal))
        {
            await _clerkUserService.UpdateUserPasswordAsync(
                resolvedClerkUserId,
                request.NewPassword,
                signOutOfOtherSessions: request.SignOutOtherSessions,
                skipPasswordChecks: false);
        }
        else
        {
            List<ClerkUserResponse> matchedClerkUsers;
            try
            {
                matchedClerkUsers = await _clerkUserService.GetUsersByEmailAsync(normalizedEmail);
            }
            catch (IdentityProviderException)
            {
                throw;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Failed to look up identity account for user {UserId} during password change.", user.Id);
                throw new InvalidOperationException("Unable to reach the authentication service right now. Please try again later.");
            }

            var existingClerkUser = matchedClerkUsers.FirstOrDefault(u => !string.IsNullOrWhiteSpace(u.Id));
            if (existingClerkUser != null)
            {
                await _clerkUserService.UpdateUserPasswordAsync(
                    existingClerkUser.Id,
                    request.NewPassword,
                    signOutOfOtherSessions: request.SignOutOtherSessions,
                    skipPasswordChecks: false);

                user.AuthUserId = existingClerkUser.Id;
                await _unitOfWork.SaveChangesAsync(cancellationToken);
            }
            else
            {
                // Account exists locally (e.g., email invitation failed), so provision directly in Clerk with the new password
                var createdClerkUser = await _clerkUserService.CreateUserAsync(new CreateClerkUserPayload
                {
                    EmailAddress = normalizedEmail,
                    FirstName = string.IsNullOrWhiteSpace(user.FirstName) ? "User" : user.FirstName.Trim(),
                    LastName = string.IsNullOrWhiteSpace(user.LastName) ? "Account" : user.LastName.Trim(),
                    Username = AdminCreateUserCommandHandler.GenerateSafeClerkUsername(user.FirstName, user.LastName, normalizedEmail),
                    Password = request.NewPassword,
                    PublicMetadata = user.IsSuperAdmin
                        ? new { is_super_admin = true, role = SystemRoles.SuperAdmin }
                        : null
                });

                user.AuthUserId = createdClerkUser.Id;
                identityAccountProvisioned = true;
                await _unitOfWork.SaveChangesAsync(cancellationToken);
            }
        }

        // 5. Write non-sensitive activity entry (never stores any password data)
        if (_userActivityService != null)
        {
            try
            {
                await _userActivityService.LogActivityAsync(
                    "AdminChangePassword",
                    $"Administrator updated sign-in password for {user.Email} (SessionsRevoked={request.SignOutOtherSessions}, IdentityProvisioned={identityAccountProvisioned}).",
                    cancellationToken);
            }
            catch (Exception auditEx)
            {
                _logger.LogWarning(auditEx, "Failed to persist activity log for admin password change on user {UserId}.", user.Id);
            }
        }

        _logger.LogInformation(
            "Administrator updated password for user {UserId} ({Email}). SessionsRevoked={SessionsRevoked}, IdentityProvisioned={Provisioned}.",
            user.Id, user.Email, request.SignOutOtherSessions, identityAccountProvisioned);

        return new AdminChangeUserPasswordResultDto
        {
            UserId = user.Id,
            Email = user.Email,
            FullName = user.GetFullName(),
            PasswordUpdated = true,
            SessionsRevoked = request.SignOutOtherSessions,
            IdentityAccountProvisioned = identityAccountProvisioned,
            Message = identityAccountProvisioned
                ? "Sign-in account activated and new password saved. The user can now log in."
                : "Password updated successfully. The user can now sign in with the new password."
        };
    }
}
