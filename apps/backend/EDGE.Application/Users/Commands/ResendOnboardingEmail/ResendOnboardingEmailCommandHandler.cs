using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using Microsoft.Extensions.Logging;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Users.Commands.AdminCreateUser;
using EDGE.Domain.Authorization;

namespace EDGE.Application.Users.Commands.ResendOnboardingEmail;

public class ResendOnboardingEmailCommandHandler : IRequestHandler<ResendOnboardingEmailCommand, ResendOnboardingEmailResultDto>
{
    private readonly IUserRepository _userRepository;
    private readonly ITenantMemberRepository _tenantMemberRepository;
    private readonly ITenantRepository _tenantRepository;
    private readonly IRoleRepository _roleRepository;
    private readonly IClerkUserService _clerkUserService;
    private readonly IEmailService _emailService;
    private readonly ISystemConfigRepository? _systemConfigRepository;
    private readonly ITenantContextService _tenantContextService;
    private readonly IUserAuthorizationService _userAuthorizationService;
    private readonly ILogger<ResendOnboardingEmailCommandHandler> _logger;

    public ResendOnboardingEmailCommandHandler(
        IUserRepository userRepository,
        ITenantMemberRepository tenantMemberRepository,
        ITenantRepository tenantRepository,
        IRoleRepository roleRepository,
        IClerkUserService clerkUserService,
        IEmailService emailService,
        ITenantContextService tenantContextService,
        IUserAuthorizationService userAuthorizationService,
        ILogger<ResendOnboardingEmailCommandHandler> logger,
        ISystemConfigRepository? systemConfigRepository = null)
    {
        _userRepository = userRepository;
        _tenantMemberRepository = tenantMemberRepository;
        _tenantRepository = tenantRepository;
        _roleRepository = roleRepository;
        _clerkUserService = clerkUserService;
        _emailService = emailService;
        _tenantContextService = tenantContextService;
        _userAuthorizationService = userAuthorizationService;
        _logger = logger;
        _systemConfigRepository = systemConfigRepository;
    }

    public async Task<ResendOnboardingEmailResultDto> Handle(ResendOnboardingEmailCommand request, CancellationToken cancellationToken)
    {
        var isSuperAdminCaller = await _userAuthorizationService.HasRoleAsync(SystemRoles.SuperAdmin, cancellationToken);
        var hasPermission = await _userAuthorizationService.HasAnyPermissionAsync(
            new[] { Permissions.ManageUsers, Permissions.CreateUsers, Permissions.UpdateUsers },
            cancellationToken);

        if (!isSuperAdminCaller && !hasPermission)
        {
            throw new UnauthorizedAccessException("You do not have permission to resend account onboarding emails.");
        }

        var user = await _userRepository.GetByIdAsync(request.UserId, cancellationToken);
        if (user == null || user.IsDeleted)
        {
            throw new InvalidOperationException("Target user account was not found.");
        }

        var memberships = (user.TenantMemberships ?? [])
            .Where(m => !m.IsDeleted && !m.IsVacant)
            .ToList();

        var membership = request.TenantId.HasValue && request.TenantId.Value != Guid.Empty
            ? memberships.FirstOrDefault(m => m.TenantId == request.TenantId.Value)
            : (_tenantContextService.TenantId.HasValue && _tenantContextService.TenantId.Value != Guid.Empty
                ? memberships.FirstOrDefault(m => m.TenantId == _tenantContextService.TenantId.Value)
                : null)
            ?? memberships.FirstOrDefault();

        var targetTenantId = membership?.TenantId ?? request.TenantId ?? _tenantContextService.TenantId;
        if (!isSuperAdminCaller)
        {
            if (!targetTenantId.HasValue || targetTenantId.Value == Guid.Empty)
            {
                throw new UnauthorizedAccessException("You can only resend onboarding emails for members of your own regional tenant.");
            }

            await _tenantContextService.EnsureUserActiveMemberAsync(
                targetTenantId.Value,
                "You can only resend onboarding emails for members of your own regional tenant.",
                cancellationToken);
        }

        var tenant = targetTenantId.HasValue && targetTenantId.Value != Guid.Empty
            ? await _tenantRepository.GetByIdAsync(targetTenantId.Value, cancellationToken)
            : null;

        var role = membership != null
            ? await _roleRepository.GetByIdAsync(membership.RoleId, cancellationToken)
            : null;

        string? configuredInternalPortalUrl = null;
        if (string.IsNullOrWhiteSpace(request.RedirectUrl) && _systemConfigRepository != null)
        {
            var internalUrlConfig = await _systemConfigRepository.GetByKeyAsync("INTERNAL_PORTAL_BASE_URL", cancellationToken);
            configuredInternalPortalUrl = internalUrlConfig?.Value;
        }

        var redirectUrl = InvitationRedirectUrlResolver.ResolveRedirectUrl(
            request.RedirectUrl,
            request.RequestOrigin,
            configuredInternalPortalUrl,
            user.IsSuperAdmin);

        string? temporaryPassword = null;
        if (request.ResetTemporaryPassword && !string.IsNullOrWhiteSpace(user.AuthUserId))
        {
            var generatedPassword = AdminCreateUserCommandHandler.GenerateSecureTemporaryPassword();
            var updated = await _clerkUserService.UpdateUserAsync(user.AuthUserId, new UpdateClerkUserPayload
            {
                Password = generatedPassword,
                SkipPasswordChecks = true
            });

            if (updated != null)
            {
                temporaryPassword = generatedPassword;
            }
            else
            {
                _logger.LogWarning("Could not reset password in identity provider while resending onboarding email for UserId {UserId}.", user.Id);
            }
        }

        var fullName = $"{user.FirstName} {user.LastName}".Trim();
        var tenantName = tenant?.Name ?? "NTC EDGE";
        var roleName = role != null && !string.IsNullOrWhiteSpace(role.Name)
            ? role.Name
            : (user.IsSuperAdmin ? "Super Administrator" : "Staff Member");

        var subject = $"Welcome to NTC EDGE — Your {tenantName} Account Credentials";
        var htmlBody = AdminCreateUserCommandHandler.BuildWelcomeEmailHtml(
            fullName: string.IsNullOrWhiteSpace(fullName) ? user.Email : fullName,
            email: user.Email,
            roleName: roleName,
            tenantName: tenantName,
            portalUrl: redirectUrl,
            temporaryPassword: temporaryPassword,
            isInvitationMode: true);

        var dispatch = await _emailService.SendEmailWithDiagnosticsAsync(
            user.Email,
            string.IsNullOrWhiteSpace(fullName) ? null : fullName,
            subject,
            htmlBody,
            overrides: null,
            cancellationToken: cancellationToken);

        var delivered = dispatch.Succeeded && !dispatch.Simulated;

        return new ResendOnboardingEmailResultDto
        {
            UserId = user.Id,
            Email = user.Email,
            Succeeded = delivered,
            Simulated = dispatch.Simulated,
            Message = dispatch.Message,
            ErrorDetail = dispatch.ErrorDetail,
            TemporaryPassword = !delivered ? temporaryPassword : null,
            ResolvedRedirectUrl = redirectUrl
        };
    }
}
