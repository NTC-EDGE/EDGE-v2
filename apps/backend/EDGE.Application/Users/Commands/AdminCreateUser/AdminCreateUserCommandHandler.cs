using System;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using Microsoft.Extensions.Logging;
using EDGE.Application.Common.Interfaces;
using EDGE.Domain.Authorization;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;

namespace EDGE.Application.Users.Commands.AdminCreateUser;

public class AdminCreateUserCommandHandler : IRequestHandler<AdminCreateUserCommand, AdminCreateUserResultDto>
{
    private readonly IClerkUserService _clerkUserService;
    private readonly IUserRepository _userRepository;
    private readonly ITenantMemberRepository _tenantMemberRepository;
    private readonly IRoleRepository _roleRepository;
    private readonly ITenantRepository _tenantRepository;
    private readonly IFieldOfficeRepository? _fieldOfficeRepository;
    private readonly ISystemConfigRepository? _systemConfigRepository;
    private readonly IEmailService? _emailService;
    private readonly ITenantContextService _tenantContextService;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserAuthorizationService _userAuthorizationService;
    private readonly IUnitOfWork _unitOfWork;
    private readonly ILogger<AdminCreateUserCommandHandler> _logger;

    public AdminCreateUserCommandHandler(
        IClerkUserService clerkUserService,
        IUserRepository userRepository,
        ITenantMemberRepository tenantMemberRepository,
        IRoleRepository roleRepository,
        ITenantRepository tenantRepository,
        ITenantContextService tenantContextService,
        ICurrentUserService currentUserService,
        IUserAuthorizationService userAuthorizationService,
        IUnitOfWork unitOfWork,
        ILogger<AdminCreateUserCommandHandler> logger,
        IFieldOfficeRepository? fieldOfficeRepository = null,
        ISystemConfigRepository? systemConfigRepository = null,
        IEmailService? emailService = null)
    {
        _clerkUserService = clerkUserService;
        _userRepository = userRepository;
        _tenantMemberRepository = tenantMemberRepository;
        _roleRepository = roleRepository;
        _tenantRepository = tenantRepository;
        _tenantContextService = tenantContextService;
        _currentUserService = currentUserService;
        _userAuthorizationService = userAuthorizationService;
        _unitOfWork = unitOfWork;
        _logger = logger;
        _fieldOfficeRepository = fieldOfficeRepository;
        _systemConfigRepository = systemConfigRepository;
        _emailService = emailService;
    }

    public async Task<AdminCreateUserResultDto> Handle(AdminCreateUserCommand request, CancellationToken cancellationToken)
    {
        var normalizedEmail = request.Email.Trim().ToLowerInvariant();
        var normalizedRoleKey = (request.RoleKey ?? SystemRoles.Evaluator).Trim().ToLowerInvariant();

        // 1. Authorization Verification
        var isSuperAdminCaller = await _userAuthorizationService.HasRoleAsync(SystemRoles.SuperAdmin, cancellationToken);
        var hasManageUsersPermission = await _userAuthorizationService.HasPermissionAsync(Permissions.ManageUsers, cancellationToken)
                                       || await _userAuthorizationService.HasPermissionAsync(Permissions.CreateUsers, cancellationToken);

        if (!isSuperAdminCaller && !hasManageUsersPermission)
        {
            _logger.LogWarning("Unauthorized user creation attempt by AuthUserId: {UserId}", _currentUserService.UserId);
            throw new UnauthorizedAccessException("You do not have permission to create users.");
        }

        // Only SuperAdmins can create SuperAdmin accounts
        if (request.IsSuperAdmin && !isSuperAdminCaller)
        {
            throw new UnauthorizedAccessException("Only Super Administrators can create or grant SuperAdmin privileges.");
        }

        // 2. Resolve Target Tenant
        Tenant? targetTenant = null;
        if (request.TenantId.HasValue && request.TenantId.Value != Guid.Empty)
        {
            targetTenant = await _tenantRepository.GetByIdAsync(request.TenantId.Value, cancellationToken);
        }
        else if (_tenantContextService.TenantId.HasValue && _tenantContextService.TenantId.Value != Guid.Empty)
        {
            targetTenant = await _tenantRepository.GetByIdAsync(_tenantContextService.TenantId.Value, cancellationToken);
        }

        if (targetTenant == null && isSuperAdminCaller)
        {
            var allTenants = await _tenantRepository.GetAllAsync(cancellationToken);
            targetTenant = allTenants.FirstOrDefault(t => t.IsActive) ?? allTenants.FirstOrDefault();
        }

        if (targetTenant == null)
        {
            throw new InvalidOperationException("No valid or active tenant found in the system. Please specify a valid TenantId.");
        }

        var targetTenantId = targetTenant.Id;

        // Ensure non-SuperAdmin callers can only create members in their own active tenant
        await _tenantContextService.EnsureUserActiveMemberAsync(
            targetTenantId,
            "You are only authorized to create and assign users for your own regional tenant.",
            cancellationToken);

        // 3. Resolve Role (prefer exact RoleId, then tenant-scoped RoleKey/Name, then standard role)
        Role? role = null;
        if (request.RoleId.HasValue && request.RoleId.Value != Guid.Empty)
        {
            role = await _roleRepository.GetByIdAsync(request.RoleId.Value, cancellationToken);
            if (role == null || (role.TenantId.HasValue && role.TenantId.Value != targetTenantId))
            {
                throw new InvalidOperationException($"Specified role ID '{request.RoleId.Value}' was not found or is not valid for this regional tenant.");
            }
        }

        if (role == null)
        {
            var tenantAndStandardRoles = (await _roleRepository.GetAllByTenantAsync(targetTenantId, cancellationToken))?.ToList() ?? [];
            var normalizedUnderscore = normalizedRoleKey.Replace('-', '_').Replace(' ', '_');
            var aliasKey = normalizedUnderscore is "regional_admin" or "regionaladmin" or "tenant_admin" or "tenantadmin" or "regional_administrator"
                ? SystemRoles.Admin
                : null;

            bool MatchesRole(Role r) =>
                r.Key.Equals(normalizedRoleKey, StringComparison.OrdinalIgnoreCase) ||
                r.Key.Equals(normalizedUnderscore, StringComparison.OrdinalIgnoreCase) ||
                r.Name.Equals(normalizedRoleKey, StringComparison.OrdinalIgnoreCase) ||
                r.Name.Replace(' ', '_').Equals(normalizedUnderscore, StringComparison.OrdinalIgnoreCase);

            // Prefer tenant-specific custom role matching this tenant before falling back to standard global roles
            role = tenantAndStandardRoles.FirstOrDefault(r => r.TenantId == targetTenantId && MatchesRole(r))
                   ?? tenantAndStandardRoles.FirstOrDefault(r => r.TenantId == null && MatchesRole(r));

            if (role == null && aliasKey != null)
            {
                role = tenantAndStandardRoles.FirstOrDefault(r => r.TenantId == targetTenantId && r.Key.Equals(aliasKey, StringComparison.OrdinalIgnoreCase))
                       ?? tenantAndStandardRoles.FirstOrDefault(r => r.TenantId == null && r.Key.Equals(aliasKey, StringComparison.OrdinalIgnoreCase));
            }

            if (role == null)
            {
                var globalByKey = await _roleRepository.GetByKeyAsync(normalizedRoleKey, cancellationToken)
                                  ?? (aliasKey != null ? await _roleRepository.GetByKeyAsync(aliasKey, cancellationToken) : null);
                if (globalByKey != null && (!globalByKey.TenantId.HasValue || globalByKey.TenantId.Value == targetTenantId))
                {
                    role = globalByKey;
                }
            }

            if (role == null)
            {
                throw new InvalidOperationException($"Specified role '{request.RoleKey}' was not found for this regional tenant.");
            }
        }

        if (role.IsSystemRole && !isSuperAdminCaller)
        {
            throw new UnauthorizedAccessException("Only Super Administrators can assign system roles.");
        }

        // 4. Verify One Email Per Account Rule (No duplicate active email allowed across any region)
        var existingUser = await _userRepository.GetByEmailAsync(normalizedEmail, cancellationToken);
        User? softDeletedUserToReactivate = null;
        if (existingUser != null)
        {
            if (!existingUser.IsDeleted)
            {
                _logger.LogWarning("Admin user creation rejected: Email '{Email}' is already registered in the system (UserId: {UserId}).", normalizedEmail, existingUser.Id);
                throw new InvalidOperationException($"An account with the email address '{normalizedEmail}' already exists. One email address must be associated with only one account across all regions.");
            }

            softDeletedUserToReactivate = existingUser;
            _logger.LogInformation("Re-provisioning previously soft-deleted user record {UserId} for email '{Email}'.", existingUser.Id, normalizedEmail);
        }

        var existingClerkUsers = await _clerkUserService.GetUsersByEmailAsync(normalizedEmail);
        ClerkUserResponse? existingClerkUserForReactivation = null;
        if (existingClerkUsers.Any())
        {
            if (softDeletedUserToReactivate != null)
            {
                existingClerkUserForReactivation = existingClerkUsers.FirstOrDefault(u =>
                    string.Equals(u.Id, softDeletedUserToReactivate.AuthUserId, StringComparison.Ordinal))
                    ?? existingClerkUsers.First();
                _logger.LogInformation(
                    "Reconciling existing identity provider user {ClerkId} for reactivated soft-deleted user {UserId} ({Email}).",
                    existingClerkUserForReactivation.Id, softDeletedUserToReactivate.Id, normalizedEmail);
            }
            else
            {
                _logger.LogWarning("Admin user creation rejected: Email '{Email}' is already registered in Clerk without a soft-deleted local record.", normalizedEmail);
                throw new InvalidOperationException(
                    $"An account with the email address '{normalizedEmail}' already exists. Use 'Assign Existing Platform User' or choose a different email address.");
            }
        }

        // 4b. Pre-validate FieldOffice BEFORE creating the user in Clerk to prevent orphaned Clerk accounts
        Guid? resolvedFieldOfficeId = request.FieldOfficeId;
        FieldOffice? mainFieldOffice = null;

        if (_fieldOfficeRepository != null)
        {
            var tenantOffices = await _fieldOfficeRepository.GetByTenantIdAsync(targetTenantId, cancellationToken);
            mainFieldOffice = tenantOffices.FirstOrDefault(f => f.Category == FieldOfficeCategory.Main)
                              ?? tenantOffices.FirstOrDefault();

            if (resolvedFieldOfficeId.HasValue && resolvedFieldOfficeId.Value != Guid.Empty)
            {
                var selectedOffice = tenantOffices.FirstOrDefault(f => f.Id == resolvedFieldOfficeId.Value)
                                     ?? await _fieldOfficeRepository.GetByIdAsync(resolvedFieldOfficeId.Value, cancellationToken);
                if (selectedOffice == null || selectedOffice.TenantId != targetTenantId)
                {
                    throw new InvalidOperationException("The selected field office does not belong to the specified regional tenant.");
                }
                resolvedFieldOfficeId = selectedOffice.Id;
            }
            else if (mainFieldOffice != null)
            {
                resolvedFieldOfficeId = mainFieldOffice.Id;
            }
        }

        // 5. Resolve Portal Sign-In URL for Welcome / Onboarding Email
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
            request.IsSuperAdmin);

        // 6. Create User directly in Clerk (avoids Clerk /v1/invitations vs /v1/users duplicate-email conflict)
        var isAutoGeneratedPassword = string.IsNullOrWhiteSpace(request.Password);
        var rawPassword = !isAutoGeneratedPassword
            ? request.Password!.Trim()
            : GenerateSecureTemporaryPassword();

        var clerkPublicMetadata = new
        {
            role = role.Key,
            tenant_id = targetTenantId.ToString(),
            is_super_admin = request.IsSuperAdmin
        };

        ClerkUserResponse clerkUser;
        bool createdNewClerkUser = false;
        if (existingClerkUserForReactivation != null)
        {
            var updated = await _clerkUserService.UpdateUserAsync(existingClerkUserForReactivation.Id, new UpdateClerkUserPayload
            {
                FirstName = request.FirstName.Trim(),
                LastName = request.LastName.Trim(),
                Password = rawPassword,
                SkipPasswordChecks = true,
                PublicMetadata = clerkPublicMetadata
            });
            clerkUser = updated ?? existingClerkUserForReactivation;
            _logger.LogInformation("Successfully reconciled existing Clerk user {ClerkId} for reactivated email: {Email}", clerkUser.Id, normalizedEmail);
        }
        else
        {
            var clerkPayload = new CreateClerkUserPayload
            {
                EmailAddress = normalizedEmail,
                Username = GenerateSafeClerkUsername(request.FirstName, request.LastName, normalizedEmail),
                FirstName = request.FirstName.Trim(),
                LastName = request.LastName.Trim(),
                Password = rawPassword,
                PublicMetadata = clerkPublicMetadata
            };

            try
            {
                clerkUser = await _clerkUserService.CreateUserAsync(clerkPayload);
                createdNewClerkUser = true;
                _logger.LogInformation("Successfully created Clerk user with Id: {ClerkId} for email: {Email}", clerkUser.Id, normalizedEmail);
            }
            catch (EDGE.Application.Common.Exceptions.IdentityProviderException ex)
                when (string.Equals(ex.ErrorCode, "duplicate_email", StringComparison.OrdinalIgnoreCase))
            {
                _logger.LogWarning("User creation rejected by identity provider: Email '{Email}' is already taken.", normalizedEmail);
                throw new InvalidOperationException($"An account with the email address '{normalizedEmail}' already exists. One email address must be associated with only one account across all regions.");
            }
            catch (InvalidOperationException ex) when (ex.Message.Contains("form_identifier_exists", StringComparison.OrdinalIgnoreCase) ||
                                                       ex.Message.Contains("form_identifier_not_unique", StringComparison.OrdinalIgnoreCase) ||
                                                       ex.Message.Contains("already exists", StringComparison.OrdinalIgnoreCase) ||
                                                       ex.Message.Contains("already taken", StringComparison.OrdinalIgnoreCase))
            {
                _logger.LogWarning("User creation rejected by identity provider: Email '{Email}' is already taken.", normalizedEmail);
                throw new InvalidOperationException($"An account with the email address '{normalizedEmail}' already exists. One email address must be associated with only one account across all regions.");
            }
        }

        // 7. Create or Reconcile Local Database User, Membership & Main Office atomically (rollback DB + newly created Clerk user on failure)
        User user;
        await _unitOfWork.BeginTransactionAsync(cancellationToken);
        try
        {
            var existingByAuthId = await _userRepository.GetByAuthUserIdAsync(clerkUser.Id, cancellationToken);
            if (existingByAuthId != null)
            {
                user = existingByAuthId;
                user.IsDeleted = false;
                user.IsDeletedBy = string.Empty;
                user.Email = normalizedEmail;
                user.FirstName = request.FirstName.Trim();
                user.LastName = request.LastName.Trim();
                user.MiddleName = request.MiddleName?.Trim();
                user.Suffix = request.Suffix?.Trim();
                user.ContactNumber = request.ContactNumber?.Trim();
                if (!string.IsNullOrWhiteSpace(request.ESignature))
                {
                    user.ESignature = request.ESignature;
                }
                user.IsSuperAdmin = request.IsSuperAdmin;
            }
            else if (softDeletedUserToReactivate != null)
            {
                user = softDeletedUserToReactivate;
                user.AuthUserId = clerkUser.Id;
                user.IsDeleted = false;
                user.IsDeletedBy = string.Empty;
                user.Email = normalizedEmail;
                user.FirstName = request.FirstName.Trim();
                user.LastName = request.LastName.Trim();
                user.MiddleName = request.MiddleName?.Trim();
                user.Suffix = request.Suffix?.Trim();
                user.ContactNumber = request.ContactNumber?.Trim();
                if (!string.IsNullOrWhiteSpace(request.ESignature))
                {
                    user.ESignature = request.ESignature;
                }
                user.IsSuperAdmin = request.IsSuperAdmin;
            }
            else
            {
                user = new User
                {
                    Id = Guid.NewGuid(),
                    AuthUserId = clerkUser.Id,
                    Email = normalizedEmail,
                    FirstName = request.FirstName.Trim(),
                    LastName = request.LastName.Trim(),
                    MiddleName = request.MiddleName?.Trim(),
                    Suffix = request.Suffix?.Trim(),
                    ContactNumber = request.ContactNumber?.Trim(),
                    ESignature = request.ESignature,
                    IsSuperAdmin = request.IsSuperAdmin
                };
                await _userRepository.AddAsync(user, cancellationToken);
            }

            TenantMember targetMember;
            var existingMembership = await _tenantMemberRepository.GetByTenantAndUserAsync(targetTenantId, user.Id, cancellationToken);
            if (existingMembership == null)
            {
                targetMember = new TenantMember
                {
                    Id = Guid.NewGuid(),
                    TenantId = targetTenantId,
                    UserId = user.Id,
                    RoleId = role.Id,
                    FieldOfficeId = resolvedFieldOfficeId,
                    JobTitle = request.JobTitle?.Trim(),
                    Level = request.Level?.Trim(),
                    Division = request.Division?.Trim() ?? string.Empty,
                    Position = request.Position?.Trim() ?? string.Empty,
                    Designation = request.Designation?.Trim()
                };
                await _tenantMemberRepository.AddAsync(targetMember, cancellationToken);
            }
            else
            {
                targetMember = existingMembership;
                existingMembership.IsDeleted = false;
                existingMembership.IsDeletedBy = string.Empty;
                existingMembership.IsVacant = false;
                existingMembership.RoleId = role.Id;
                if (resolvedFieldOfficeId.HasValue) existingMembership.FieldOfficeId = resolvedFieldOfficeId.Value;
                if (!string.IsNullOrWhiteSpace(request.JobTitle)) existingMembership.JobTitle = request.JobTitle.Trim();
                if (!string.IsNullOrWhiteSpace(request.Level)) existingMembership.Level = request.Level.Trim();
                if (!string.IsNullOrWhiteSpace(request.Division)) existingMembership.Division = request.Division.Trim();
                if (!string.IsNullOrWhiteSpace(request.Position)) existingMembership.Position = request.Position.Trim();
                if (!string.IsNullOrWhiteSpace(request.Designation)) existingMembership.Designation = request.Designation.Trim();
            }

            await _unitOfWork.SaveChangesAsync(cancellationToken);

            // If the tenant had no active Main Office yet, reactivate a soft-deleted one or auto-create it using the newly created member as OIC
            if (_fieldOfficeRepository != null && mainFieldOffice == null)
            {
                var cleanTenantName = targetTenant.Name.Trim();
                var mainOfficeName = cleanTenantName.EndsWith("Main Office", StringComparison.OrdinalIgnoreCase)
                    ? cleanTenantName
                    : $"{cleanTenantName} - Main Office";
                var mainOfficeCode = BuildSafeMainOfficeCode(targetTenant.Code);

                var deletedMainOffice = await _fieldOfficeRepository.GetByTenantAndCodeIncludingDeletedAsync(
                    targetTenantId,
                    mainOfficeCode,
                    cancellationToken);

                if (deletedMainOffice != null)
                {
                    deletedMainOffice.IsDeleted = false;
                    deletedMainOffice.IsDeletedBy = string.Empty;
                    deletedMainOffice.Name = mainOfficeName;
                    deletedMainOffice.Category = FieldOfficeCategory.Main;
                    deletedMainOffice.RegionId = targetTenant.RegionId;
                    deletedMainOffice.OfficerInChargeId = targetMember.Id;
                    deletedMainOffice.IsActive = true;
                    mainFieldOffice = deletedMainOffice;
                }
                else
                {
                    mainFieldOffice = new FieldOffice
                    {
                        Id = Guid.NewGuid(),
                        TenantId = targetTenantId,
                        Name = mainOfficeName,
                        Code = mainOfficeCode,
                        Category = FieldOfficeCategory.Main,
                        Description = !string.IsNullOrWhiteSpace(targetTenant.Description)
                            ? targetTenant.Description
                            : $"Regional Main Office for {cleanTenantName}",
                        RegionId = targetTenant.RegionId,
                        Address = cleanTenantName,
                        ContactPhone = string.Empty,
                        ContactEmail = string.Empty,
                        OfficerInChargeId = targetMember.Id,
                        IsActive = true,
                        AllowSpectrumInspection = true,
                        AllowPermitIssuance = true,
                        AllowComplaintReception = true
                    };
                    await _fieldOfficeRepository.AddAsync(mainFieldOffice, cancellationToken);
                }

                if (!targetMember.FieldOfficeId.HasValue || targetMember.FieldOfficeId.Value == Guid.Empty)
                {
                    targetMember.FieldOfficeId = mainFieldOffice.Id;
                    resolvedFieldOfficeId = mainFieldOffice.Id;
                }
                await _unitOfWork.SaveChangesAsync(cancellationToken);
            }

            await _unitOfWork.CommitTransactionAsync(cancellationToken);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Database persistence failed after provisioning Clerk user {ClerkId} for {Email}. Rolling back transaction.", clerkUser.Id, normalizedEmail);
            try
            {
                await _unitOfWork.RollbackTransactionAsync(cancellationToken);
            }
            catch (Exception rollbackEx)
            {
                _logger.LogWarning(rollbackEx, "Database transaction rollback failed while handling error for {Email}.", normalizedEmail);
            }

            if (createdNewClerkUser)
            {
                await _clerkUserService.DeleteUserAsync(clerkUser.Id);
            }
            throw;
        }

        // 8. Dispatch Branded Account Onboarding / Welcome Email via IEmailService (never blocks provisioning)
        var welcomeEmailSent = false;
        string? emailDeliveryMessage = null;
        var shouldSendEmail = request.SendWelcomeEmail ?? (request.SendInvitation || isAutoGeneratedPassword);

        if (_emailService != null && shouldSendEmail)
        {
            try
            {
                var fullName = $"{user.FirstName} {user.LastName}".Trim();
                var subject = request.SendInvitation
                    ? $"Welcome to NTC EDGE — Your {targetTenant.Name} Account is Ready"
                    : $"NTC EDGE Account Created — {targetTenant.Name}";
                var htmlBody = BuildWelcomeEmailHtml(
                    fullName: fullName,
                    email: normalizedEmail,
                    roleName: string.IsNullOrWhiteSpace(role.Name) ? role.Key : role.Name,
                    tenantName: targetTenant.Name,
                    portalUrl: redirectUrl,
                    temporaryPassword: isAutoGeneratedPassword ? rawPassword : null,
                    isInvitationMode: request.SendInvitation);

                var dispatchResult = await _emailService.SendEmailWithDiagnosticsAsync(
                    normalizedEmail,
                    fullName,
                    subject,
                    htmlBody,
                    overrides: null,
                    cancellationToken: cancellationToken);

                if (dispatchResult != null)
                {
                    welcomeEmailSent = dispatchResult.Succeeded && !dispatchResult.Simulated;
                    emailDeliveryMessage = welcomeEmailSent
                        ? dispatchResult.Message
                        : (string.IsNullOrWhiteSpace(dispatchResult.ErrorDetail)
                            ? dispatchResult.Message
                            : $"{dispatchResult.Message} {dispatchResult.ErrorDetail}");
                }
                else
                {
                    welcomeEmailSent = await _emailService.SendEmailAsync(
                        normalizedEmail,
                        fullName,
                        subject,
                        htmlBody,
                        cancellationToken);
                    emailDeliveryMessage = welcomeEmailSent
                        ? "Onboarding email sent."
                        : "Onboarding email could not be delivered. Check System Configuration > Email settings.";
                }
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to send onboarding welcome email to {Email}. User account was still provisioned cleanly.", normalizedEmail);
                emailDeliveryMessage = "Onboarding email could not be delivered. Check System Configuration > Email settings.";
            }
        }
        else if (!shouldSendEmail)
        {
            emailDeliveryMessage = "Welcome email was not requested for this account.";
        }
        else
        {
            emailDeliveryMessage = "Email service is unavailable on this server.";
        }

        // Always return the generated temporary password if manual mode OR if invitation email failed,
        // so the admin can securely share credentials instead of locking the new user out.
        var exposedTemporaryPassword = isAutoGeneratedPassword && (!request.SendInvitation || !welcomeEmailSent)
            ? rawPassword
            : null;

        return new AdminCreateUserResultDto
        {
            Id = user.Id,
            AuthUserId = user.AuthUserId,
            Email = user.Email,
            FirstName = user.FirstName,
            LastName = user.LastName,
            MiddleName = user.MiddleName,
            Suffix = user.Suffix,
            ContactNumber = user.ContactNumber,
            RoleKey = role.Key,
            TenantId = targetTenantId,
            FieldOfficeId = resolvedFieldOfficeId,
            JobTitle = request.JobTitle,
            Level = request.Level,
            Division = request.Division,
            Position = request.Position,
            Designation = request.Designation,
            IsSuperAdmin = user.IsSuperAdmin,
            InvitationSent = welcomeEmailSent,
            WelcomeEmailSent = welcomeEmailSent,
            EmailDeliveryMessage = emailDeliveryMessage,
            TemporaryPassword = exposedTemporaryPassword,
            ResolvedRedirectUrl = redirectUrl,
            CreatedAt = user.CreatedAt
        };
    }

    internal static string BuildWelcomeEmailHtml(
        string fullName,
        string email,
        string roleName,
        string tenantName,
        string? portalUrl,
        string? temporaryPassword,
        bool isInvitationMode)
    {
        var safeName = WebUtility.HtmlEncode(fullName);
        var safeEmail = WebUtility.HtmlEncode(email);
        var safeRole = WebUtility.HtmlEncode(roleName);
        var safeTenant = WebUtility.HtmlEncode(tenantName);
        var safeUrl = !string.IsNullOrWhiteSpace(portalUrl) ? WebUtility.HtmlEncode(portalUrl) : null;
        var safeTempPwd = !string.IsNullOrWhiteSpace(temporaryPassword) ? WebUtility.HtmlEncode(temporaryPassword) : null;

        var credentialsBlock = safeTempPwd != null
            ? $"<p style=\"margin:12px 0;padding:12px 14px;background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;font-family:monospace;font-size:14px;\"><strong>Email:</strong> {safeEmail}<br/><strong>Temporary Password:</strong> {safeTempPwd}</p><p style=\"color:#475569;font-size:13px;\">Sign in with these credentials or use <strong>Forgot Password</strong> to set a personal password. If email verification is enabled, a 6-digit verification code will be sent to this email.</p>"
            : $"<p style=\"margin:12px 0;padding:12px 14px;background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;font-size:14px;\"><strong>Email:</strong> {safeEmail}</p><p style=\"color:#475569;font-size:13px;\">{(isInvitationMode ? "Sign in using the password provided by your administrator, or use <strong>Forgot Password</strong> on the sign-in screen to set a personal password." : "Sign in using the credentials provided by your administrator.")}</p>";

        var actionButton = safeUrl != null
            ? $"<p style=\"margin:20px 0;\"><a href=\"{safeUrl}\" style=\"display:inline-block;padding:11px 20px;background:#1E3A8A;color:#FFFFFF;text-decoration:none;border-radius:8px;font-weight:600;\">Open NTC EDGE Portal</a></p>"
            : string.Empty;

        return $@"<div style=""font-family:Inter,Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;color:#0F172A;line-height:1.55;"">
  <h2 style=""margin:0 0 8px;color:#1E3A8A;"">Welcome to NTC EDGE</h2>
  <p>Hello <strong>{safeName}</strong>,</p>
  <p>Your account has been created for <strong>{safeTenant}</strong> with the role <strong>{safeRole}</strong>.</p>
  {credentialsBlock}
  {actionButton}
</div>";
    }

    internal static string GenerateSecureTemporaryPassword()
    {
        var randomBytes = new byte[8];
        RandomNumberGenerator.Fill(randomBytes);
        var randomSuffix = Convert.ToHexString(randomBytes)[..8];
        return $"NtcStaff_{randomSuffix}!";
    }

    internal static string GenerateSafeClerkUsername(string firstName, string lastName, string email)
    {
        var cleanFirst = EDGE.Application.Common.Helpers.TextNormalizationHelper.FoldToAsciiAlphanumeric(firstName);
        var cleanLast = EDGE.Application.Common.Helpers.TextNormalizationHelper.FoldToAsciiAlphanumeric(lastName);

        string baseName;
        if (!string.IsNullOrWhiteSpace(cleanFirst) && !string.IsNullOrWhiteSpace(cleanLast))
        {
            baseName = $"{cleanFirst}_{cleanLast}";
        }
        else if (!string.IsNullOrWhiteSpace(cleanFirst))
        {
            baseName = cleanFirst;
        }
        else if (!string.IsNullOrWhiteSpace(cleanLast))
        {
            baseName = cleanLast;
        }
        else
        {
            var emailPrefix = email.Split('@')[0];
            baseName = EDGE.Application.Common.Helpers.TextNormalizationHelper.FoldToAsciiAlphanumeric(emailPrefix);
        }

        if (string.IsNullOrWhiteSpace(baseName) || baseName.Length < 3)
        {
            baseName = "user";
        }
        else if (baseName.Length > 57)
        {
            baseName = baseName[..57];
        }

        var randomSuffix = Guid.NewGuid().ToString("N")[..6];
        return $"{baseName}_{randomSuffix}";
    }

    internal static string BuildSafeMainOfficeCode(string? tenantCode)
    {
        var prefix = string.IsNullOrWhiteSpace(tenantCode)
            ? "NTC"
            : tenantCode.Trim().ToUpperInvariant();
        if (prefix.Length > 45)
        {
            prefix = prefix[..45];
        }
        return $"{prefix}-MAIN";
    }
}
