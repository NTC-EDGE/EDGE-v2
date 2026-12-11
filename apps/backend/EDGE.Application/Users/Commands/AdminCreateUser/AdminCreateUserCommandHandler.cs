using System;
using System.Linq;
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
        ISystemConfigRepository? systemConfigRepository = null)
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

            bool MatchesRole(Role r) =>
                r.Key.Equals(normalizedRoleKey, StringComparison.OrdinalIgnoreCase) ||
                r.Key.Equals(normalizedUnderscore, StringComparison.OrdinalIgnoreCase) ||
                r.Name.Equals(normalizedRoleKey, StringComparison.OrdinalIgnoreCase) ||
                r.Name.Replace(' ', '_').Equals(normalizedUnderscore, StringComparison.OrdinalIgnoreCase);

            // Prefer tenant-specific custom role matching this tenant before falling back to standard global roles
            role = tenantAndStandardRoles.FirstOrDefault(r => r.TenantId == targetTenantId && MatchesRole(r))
                   ?? tenantAndStandardRoles.FirstOrDefault(r => r.TenantId == null && MatchesRole(r));

            if (role == null)
            {
                var globalByKey = await _roleRepository.GetByKeyAsync(normalizedRoleKey, cancellationToken);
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

        // 4. Verify One Email Per Account Rule (No duplicate email allowed across any region)
        var existingUser = await _userRepository.GetByEmailAsync(normalizedEmail, cancellationToken);
        if (existingUser != null)
        {
            _logger.LogWarning("Admin user creation rejected: Email '{Email}' is already registered in the system (UserId: {UserId}).", normalizedEmail, existingUser.Id);
            throw new InvalidOperationException($"An account with the email address '{normalizedEmail}' already exists. One email address must be associated with only one account across all regions.");
        }

        var existingClerkUsers = await _clerkUserService.GetUsersByEmailAsync(normalizedEmail);
        if (existingClerkUsers.Any())
        {
            _logger.LogWarning("Admin user creation rejected: Email '{Email}' is already registered in Clerk.", normalizedEmail);
            throw new InvalidOperationException($"An account with the email address '{normalizedEmail}' already exists. One email address must be associated with only one account across all regions.");
        }

        // 5. Dispatch Clerk Email Invitation (if enabled)
        string? configuredInternalPortalUrl = null;
        if (request.SendInvitation && string.IsNullOrWhiteSpace(request.RedirectUrl) && _systemConfigRepository != null)
        {
            var internalUrlConfig = await _systemConfigRepository.GetByKeyAsync("INTERNAL_PORTAL_BASE_URL", cancellationToken);
            configuredInternalPortalUrl = internalUrlConfig?.Value;
        }

        var redirectUrl = InvitationRedirectUrlResolver.ResolveRedirectUrl(
            request.RedirectUrl,
            request.RequestOrigin,
            configuredInternalPortalUrl,
            request.IsSuperAdmin);
        var invitationSent = false;

        if (request.SendInvitation)
        {
            try
            {
                var invitation = await _clerkUserService.CreateInvitationAsync(new CreateClerkInvitationPayload
                {
                    EmailAddress = normalizedEmail,
                    PublicMetadata = new
                    {
                        role = role.Key,
                        tenant_id = targetTenantId.ToString(),
                        is_super_admin = request.IsSuperAdmin
                    },
                    RedirectUrl = redirectUrl,
                    Notify = true,
                    IgnoreExisting = false
                });
                invitationSent = true;
                _logger.LogInformation("Clerk invitation sent successfully to: {Email} with RedirectUrl: {RedirectUrl}", normalizedEmail, redirectUrl);
            }
            catch (InvalidOperationException ex) when (ex.Message.Contains("form_identifier_exists", StringComparison.OrdinalIgnoreCase) ||
                                                       ex.Message.Contains("already exists", StringComparison.OrdinalIgnoreCase))
            {
                _logger.LogWarning("Clerk invitation rejected: User {Email} is already registered.", normalizedEmail);
                throw new InvalidOperationException($"An account with the email address '{normalizedEmail}' already exists. One email address must be associated with only one account across all regions.");
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to dispatch Clerk invitation email to: {Email}. Proceeding with user provisioning.", normalizedEmail);
            }
        }

        // 6. Create User in Clerk
        var rawPassword = !string.IsNullOrWhiteSpace(request.Password)
            ? request.Password
            : GenerateSecureTemporaryPassword();

        var clerkPayload = new CreateClerkUserPayload
        {
            EmailAddress = normalizedEmail,
            Username = GenerateSafeClerkUsername(request.FirstName, request.LastName, normalizedEmail),
            FirstName = request.FirstName.Trim(),
            LastName = request.LastName.Trim(),
            Password = rawPassword,
            PublicMetadata = new
            {
                role = role.Key,
                tenant_id = targetTenantId.ToString(),
                is_super_admin = request.IsSuperAdmin
            }
        };

        ClerkUserResponse clerkUser;
        try
        {
            clerkUser = await _clerkUserService.CreateUserAsync(clerkPayload);
            _logger.LogInformation("Successfully created Clerk user with Id: {ClerkId} for email: {Email}", clerkUser.Id, normalizedEmail);
        }
        catch (InvalidOperationException ex) when (ex.Message.Contains("form_identifier_exists", StringComparison.OrdinalIgnoreCase) ||
                                                   ex.Message.Contains("form_identifier_not_unique", StringComparison.OrdinalIgnoreCase) ||
                                                   ex.Message.Contains("already exists", StringComparison.OrdinalIgnoreCase) ||
                                                   ex.Message.Contains("already taken", StringComparison.OrdinalIgnoreCase))
        {
            _logger.LogWarning("User creation rejected by Clerk: Email '{Email}' is already taken.", normalizedEmail);
            throw new InvalidOperationException($"An account with the email address '{normalizedEmail}' already exists. One email address must be associated with only one account across all regions.");
        }

        // 7. Create Local Database User
        var user = new User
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

        // 7. Create or Update Tenant Membership (Ensuring TenantId and FieldOfficeId are always assigned)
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
            existingMembership.RoleId = role.Id;
            if (resolvedFieldOfficeId.HasValue) existingMembership.FieldOfficeId = resolvedFieldOfficeId.Value;
            if (!string.IsNullOrWhiteSpace(request.JobTitle)) existingMembership.JobTitle = request.JobTitle.Trim();
            if (!string.IsNullOrWhiteSpace(request.Level)) existingMembership.Level = request.Level.Trim();
            if (!string.IsNullOrWhiteSpace(request.Division)) existingMembership.Division = request.Division.Trim();
            if (!string.IsNullOrWhiteSpace(request.Position)) existingMembership.Position = request.Position.Trim();
            if (!string.IsNullOrWhiteSpace(request.Designation)) existingMembership.Designation = request.Designation.Trim();
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        // If the tenant had no Main Office yet, auto-create it now using the newly created member as OIC
        if (_fieldOfficeRepository != null && mainFieldOffice == null)
        {
            var cleanTenantName = targetTenant.Name.Trim();
            var mainOfficeName = cleanTenantName.EndsWith("Main Office", StringComparison.OrdinalIgnoreCase)
                ? cleanTenantName
                : $"{cleanTenantName} - Main Office";
            var mainOfficeCode = $"{(string.IsNullOrWhiteSpace(targetTenant.Code) ? "NTC" : targetTenant.Code.Trim().ToUpperInvariant())}-MAIN";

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
            if (!targetMember.FieldOfficeId.HasValue || targetMember.FieldOfficeId.Value == Guid.Empty)
            {
                targetMember.FieldOfficeId = mainFieldOffice.Id;
                resolvedFieldOfficeId = mainFieldOffice.Id;
            }
            await _unitOfWork.SaveChangesAsync(cancellationToken);
        }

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
            InvitationSent = invitationSent,
            ResolvedRedirectUrl = invitationSent ? redirectUrl : null,
            CreatedAt = user.CreatedAt
        };
    }

    private static string GenerateSecureTemporaryPassword()
    {
        var randomBytes = new byte[8];
        RandomNumberGenerator.Fill(randomBytes);
        var randomSuffix = Convert.ToHexString(randomBytes)[..8];
        return $"NtcStaff_{randomSuffix}!";
    }

    private static string GenerateSafeClerkUsername(string firstName, string lastName, string email)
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

        var randomSuffix = Guid.NewGuid().ToString("N")[..6];
        var username = $"{baseName}_{randomSuffix}";

        if (username.Length > 64)
        {
            username = username[..64];
        }

        return username;
    }
}
