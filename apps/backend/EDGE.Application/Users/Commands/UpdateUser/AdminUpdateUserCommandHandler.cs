using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using Microsoft.Extensions.Logging;
using EDGE.Domain.Entities;
using EDGE.Domain.Enums;
using EDGE.Domain.Authorization;
using EDGE.Application.Common.Interfaces;

namespace EDGE.Application.Users.Commands.UpdateUser;

public class AdminUpdateUserCommandHandler : IRequestHandler<AdminUpdateUserCommand, User?>
{
    private readonly IUserRepository _userRepository;
    private readonly ITenantMemberRepository _tenantMemberRepository;
    private readonly IRoleRepository _roleRepository;
    private readonly ITenantContextService _tenantContextService;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IClerkUserService _clerkUserService;
    private readonly ILogger<AdminUpdateUserCommandHandler> _logger;
    private readonly IFieldOfficeRepository? _fieldOfficeRepository;

    public AdminUpdateUserCommandHandler(
        IUserRepository userRepository,
        ITenantMemberRepository tenantMemberRepository,
        IRoleRepository roleRepository,
        ITenantContextService tenantContextService,
        IUnitOfWork unitOfWork,
        IClerkUserService clerkUserService,
        ILogger<AdminUpdateUserCommandHandler> logger,
        IFieldOfficeRepository? fieldOfficeRepository = null)
    {
        _userRepository = userRepository;
        _tenantMemberRepository = tenantMemberRepository;
        _roleRepository = roleRepository;
        _tenantContextService = tenantContextService;
        _unitOfWork = unitOfWork;
        _clerkUserService = clerkUserService;
        _logger = logger;
        _fieldOfficeRepository = fieldOfficeRepository;
    }

    public async Task<User?> Handle(AdminUpdateUserCommand request, CancellationToken cancellationToken)
    {
        var user = await _userRepository.GetByIdAsync(request.Id, cancellationToken);
        if (user == null) return null;

        var isSuperAdminCaller = await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);
        if (request.IsSuperAdmin.HasValue && request.IsSuperAdmin.Value && !isSuperAdminCaller)
        {
            throw new UnauthorizedAccessException("Only Super Administrators can grant SuperAdmin privileges.");
        }

        user.FirstName = request.FirstName.Trim();
        user.LastName = request.LastName.Trim();
        if (!string.IsNullOrWhiteSpace(request.Email))
        {
            user.Email = request.Email.Trim().ToLowerInvariant();
        }
        if (request.MiddleName != null) user.MiddleName = request.MiddleName.Trim();
        if (request.Suffix != null) user.Suffix = request.Suffix.Trim();
        if (request.ContactNumber != null) user.ContactNumber = request.ContactNumber.Trim();
        if (request.ESignature != null) user.ESignature = request.ESignature;
        if (request.IsSuperAdmin.HasValue)
        {
            if (user.IsSuperAdmin && !request.IsSuperAdmin.Value)
            {
                var superAdminCount = await _userRepository.CountSuperAdminsAsync(cancellationToken);
                if (superAdminCount <= 1)
                {
                    throw new InvalidOperationException("Operation failed: Cannot revoke SuperAdmin privilege from the sole remaining SuperAdmin in the system.");
                }
            }
            user.IsSuperAdmin = request.IsSuperAdmin.Value;
        }

        // Update Tenant Membership if TenantId is provided
        string? syncedRoleKey = null;
        Guid? syncedTenantId = null;
        if (request.TenantId.HasValue && request.TenantId.Value != Guid.Empty)
        {
            syncedTenantId = request.TenantId.Value;
            await _tenantContextService.EnsureUserActiveMemberAsync(
                request.TenantId.Value,
                "You are only authorized to update users in your own regional tenant.",
                cancellationToken);

            var membership = await _tenantMemberRepository.GetByTenantAndUserAsync(request.TenantId.Value, user.Id, cancellationToken);
            if (membership != null)
            {
                if (request.RoleId.HasValue && request.RoleId.Value != Guid.Empty)
                {
                    var roleById = await _roleRepository.GetByIdAsync(request.RoleId.Value, cancellationToken);
                    if (roleById != null && (roleById.TenantId == null || roleById.TenantId == request.TenantId.Value) && (!roleById.IsSystemRole || isSuperAdminCaller))
                    {
                        membership.RoleId = roleById.Id;
                        syncedRoleKey = roleById.Key;
                    }
                }
                else if (!string.IsNullOrWhiteSpace(request.RoleKey))
                {
                    var normalizedRoleKey = request.RoleKey.Trim().ToLowerInvariant();
                    var normalizedUnderscore = normalizedRoleKey.Replace('-', '_').Replace(' ', '_');
                    var tenantRoles = (await _roleRepository.GetAllByTenantAsync(request.TenantId.Value, cancellationToken))?.ToList() ?? [];
                    bool MatchesRole(Role r) =>
                        r.Key.Equals(normalizedRoleKey, StringComparison.OrdinalIgnoreCase) ||
                        r.Key.Equals(normalizedUnderscore, StringComparison.OrdinalIgnoreCase) ||
                        r.Name.Equals(normalizedRoleKey, StringComparison.OrdinalIgnoreCase) ||
                        r.Name.Replace(' ', '_').Equals(normalizedUnderscore, StringComparison.OrdinalIgnoreCase);

                    var role = tenantRoles.FirstOrDefault(r => r.TenantId == request.TenantId.Value && MatchesRole(r))
                               ?? tenantRoles.FirstOrDefault(r => r.TenantId == null && MatchesRole(r));
                    if (role == null)
                    {
                        var globalByKey = await _roleRepository.GetByKeyAsync(normalizedRoleKey, cancellationToken);
                        if (globalByKey != null && (!globalByKey.TenantId.HasValue || globalByKey.TenantId.Value == request.TenantId.Value))
                        {
                            role = globalByKey;
                        }
                    }
                    if (role != null && (!role.IsSystemRole || isSuperAdminCaller))
                    {
                        membership.RoleId = role.Id;
                        syncedRoleKey = role.Key;
                    }
                }

                if (request.FieldOfficeId.HasValue && request.FieldOfficeId.Value != Guid.Empty)
                {
                    if (_fieldOfficeRepository != null)
                    {
                        var requestedOffice = await _fieldOfficeRepository.GetByIdAsync(request.FieldOfficeId.Value, cancellationToken);
                        if (requestedOffice == null || requestedOffice.IsDeleted || requestedOffice.TenantId != request.TenantId.Value)
                        {
                            throw new InvalidOperationException("The selected Field Office does not exist or does not belong to the employee's assigned Tenant.");
                        }
                        if (membership.FieldOfficeId != requestedOffice.Id && !requestedOffice.IsActive)
                        {
                            throw new InvalidOperationException("Cannot reassign an employee to an inactive Field Office.");
                        }
                    }
                    membership.FieldOfficeId = request.FieldOfficeId.Value;
                }
                else if (membership.FieldOfficeId == null && _fieldOfficeRepository != null)
                {
                    var tenantOffices = await _fieldOfficeRepository.GetByTenantIdAsync(request.TenantId.Value, cancellationToken);
                    var mainOffice = tenantOffices.FirstOrDefault(fo => fo.Category == FieldOfficeCategory.Main && fo.IsActive)
                                     ?? tenantOffices.FirstOrDefault(fo => fo.Category == FieldOfficeCategory.Main)
                                     ?? tenantOffices.FirstOrDefault(fo => fo.IsActive)
                                     ?? tenantOffices.FirstOrDefault();
                    if (mainOffice != null)
                    {
                        membership.FieldOfficeId = mainOffice.Id;
                    }
                }
                if (request.JobTitle != null) membership.JobTitle = request.JobTitle.Trim();
                if (request.Level != null) membership.Level = request.Level.Trim();
                if (request.Division != null) membership.Division = request.Division.Trim();
                if (request.Position != null) membership.Position = request.Position.Trim();
                if (request.Designation != null) membership.Designation = request.Designation.Trim();
            }
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        // Sync user profile and role/tenant metadata updates to Clerk if user has an external AuthUserId
        if (!string.IsNullOrWhiteSpace(user.AuthUserId) && user.AuthUserId.StartsWith("user_"))
        {
            try
            {
                object? publicMetadata = null;
                if (request.IsSuperAdmin.HasValue || !string.IsNullOrWhiteSpace(syncedRoleKey))
                {
                    var metaDict = new System.Collections.Generic.Dictionary<string, object>
                    {
                        ["is_super_admin"] = user.IsSuperAdmin
                    };
                    if (!string.IsNullOrWhiteSpace(syncedRoleKey))
                    {
                        metaDict["role"] = syncedRoleKey;
                    }
                    if (syncedTenantId.HasValue)
                    {
                        metaDict["tenant_id"] = syncedTenantId.Value.ToString();
                    }
                    publicMetadata = metaDict;
                }

                await _clerkUserService.UpdateUserAsync(user.AuthUserId, new UpdateClerkUserPayload
                {
                    FirstName = user.FirstName,
                    LastName = user.LastName,
                    PublicMetadata = publicMetadata
                });
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to synchronize updated user data to Clerk for UserId: {UserId} (AuthUserId: {AuthUserId})", user.Id, user.AuthUserId);
            }
        }

        return user;
    }
}
