using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Applicants.Dtos;
using EDGE.Application.Applications.Dtos;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.Common.Models;

using EDGE.Domain.Authorization;

namespace EDGE.Application.Applications.Queries.GetAllApplications;

public class GetAllApplicationsQueryHandler : IRequestHandler<GetAllApplicationsQuery, ApiResponse<PagedApplicationListDto>>
{
    private readonly IApplicationFullRepository _repository;
    private readonly ICurrentUserService _currentUserService;
    private readonly IUserRepository _userRepository;
    private readonly IUserAuthorizationService _authService;
    private readonly ITenantContextService _tenantContextService;
    private readonly ITenantMemberRepository _tenantMemberRepository;
    private readonly IFieldOfficeRepository _fieldOfficeRepository;
    private readonly IRegionalConfigurationService? _regionalConfigurationService;
    private readonly ITenantDataVisibilityService? _tenantDataVisibilityService;

    public GetAllApplicationsQueryHandler(
        IApplicationFullRepository repository,
        ICurrentUserService currentUserService,
        IUserRepository userRepository,
        IUserAuthorizationService authService,
        ITenantContextService tenantContextService,
        ITenantMemberRepository tenantMemberRepository,
        IFieldOfficeRepository fieldOfficeRepository,
        IRegionalConfigurationService? regionalConfigurationService = null,
        ITenantDataVisibilityService? tenantDataVisibilityService = null)
    {
        _repository = repository;
        _currentUserService = currentUserService;
        _userRepository = userRepository;
        _authService = authService;
        _tenantContextService = tenantContextService;
        _tenantMemberRepository = tenantMemberRepository;
        _fieldOfficeRepository = fieldOfficeRepository;
        _regionalConfigurationService = regionalConfigurationService;
        _tenantDataVisibilityService = tenantDataVisibilityService;
    }

    public async Task<ApiResponse<PagedApplicationListDto>> Handle(GetAllApplicationsQuery request, CancellationToken cancellationToken)
    {
        var userIdStr = _currentUserService.UserId;
        if (string.IsNullOrEmpty(userIdStr))
        {
            return ApiResponse<PagedApplicationListDto>.Fail("401 Unauthorized: User authentication context missing.");
        }

        Guid? resolvedUserId = null;
        string? resolvedEmail = null;
        if (Guid.TryParse(userIdStr, out var parsedGuid))
        {
            resolvedUserId = parsedGuid;
        }
        else
        {
            var dbUser = await _userRepository.GetByAuthUserIdAsync(userIdStr, cancellationToken);
            if (dbUser != null)
            {
                resolvedUserId = dbUser.Id;
                resolvedEmail = dbUser.Email;
            }
            else
            {
                resolvedUserId = CreateGuidFromString(userIdStr);
            }
        }

        // Determine whether to filter strictly by the logged-in user:
        bool shouldFilterByMine = string.Equals(request.Scope, "mine", StringComparison.OrdinalIgnoreCase);

        if (!shouldFilterByMine)
        {
            bool isStaff = !string.IsNullOrEmpty(request.QueueTab) ||
                           !string.IsNullOrEmpty(request.Scope) ||
                           await _authService.HasAnyPermissionAsync(new[]
                           {
                               Permissions.ViewAllApplications,
                               Permissions.EvaluateApplication,
                               Permissions.ApproveApplication,
                               Permissions.CreateBilling,
                               Permissions.ApproveSoa,
                               Permissions.CollectPayment
                           }, cancellationToken);

            shouldFilterByMine = !isStaff;
        }

        Guid? filterUserId = shouldFilterByMine ? resolvedUserId : null;
        string? filterEmail = shouldFilterByMine ? resolvedEmail : null;

        Guid? filterTenantId = null;
        List<Guid>? filterTenantIds = null;

        var isSuperAdmin = await _tenantContextService.IsCurrentUserSuperAdminAsync(cancellationToken);
        if (shouldFilterByMine)
        {
            if (request.TenantId.HasValue && request.TenantId.Value != Guid.Empty)
            {
                filterTenantId = request.TenantId.Value;
            }
        }
        else if (!isSuperAdmin)
        {
            if (request.TenantId.HasValue && request.TenantId.Value != Guid.Empty)
            {
                var isMember = await _tenantContextService.IsUserActiveMemberAsync(request.TenantId.Value, cancellationToken);
                if (!isMember)
                {
                    return ApiResponse<PagedApplicationListDto>.Success(new PagedApplicationListDto(), "No applications found for specified tenant.");
                }
                filterTenantId = request.TenantId.Value;
            }
            else if (_tenantContextService.TenantId.HasValue && _tenantContextService.TenantId.Value != Guid.Empty)
            {
                var isMember = await _tenantContextService.IsUserActiveMemberOfCurrentTenantAsync(cancellationToken);
                if (isMember)
                {
                    filterTenantId = _tenantContextService.TenantId.Value;
                }
                else
                {
                    return ApiResponse<PagedApplicationListDto>.Success(new PagedApplicationListDto(), "No applications found for tenant context.");
                }
            }
            else
            {
                var activeTenantIds = await _tenantContextService.GetUserActiveTenantIdsAsync(cancellationToken);
                if (activeTenantIds.Count > 0)
                {
                    filterTenantIds = activeTenantIds;
                }
            }
        }
        else if (request.TenantId.HasValue && request.TenantId.Value != Guid.Empty)
        {
            if (_tenantDataVisibilityService != null &&
                !await _tenantDataVisibilityService.CanCurrentUserViewTenantOperationalDataAsync(request.TenantId.Value, cancellationToken))
            {
                return ApiResponse<PagedApplicationListDto>.Success(
                    new PagedApplicationListDto(),
                    "This regional office has restricted System Admin access to its operational data.");
            }
            filterTenantId = request.TenantId.Value;
        }
        else if (_tenantContextService.TenantId.HasValue && _tenantContextService.TenantId.Value != Guid.Empty)
        {
            if (_tenantDataVisibilityService != null &&
                !await _tenantDataVisibilityService.CanCurrentUserViewTenantOperationalDataAsync(_tenantContextService.TenantId.Value, cancellationToken))
            {
                return ApiResponse<PagedApplicationListDto>.Success(
                    new PagedApplicationListDto(),
                    "This regional office has restricted System Admin access to its operational data.");
            }
            filterTenantId = _tenantContextService.TenantId.Value;
        }
        else if (_tenantDataVisibilityService != null)
        {
            var restrictedTenantIds = await _tenantDataVisibilityService.GetRestrictedTenantIdsForCurrentUserAsync(cancellationToken);
            if (restrictedTenantIds.Count > 0)
            {
                var activeTenantIds = await _tenantContextService.GetUserActiveTenantIdsAsync(cancellationToken);
                var allowedTenantIds = activeTenantIds.Where(id => !restrictedTenantIds.Contains(id)).ToList();
                if (allowedTenantIds.Count == 0)
                {
                    return ApiResponse<PagedApplicationListDto>.Success(
                        new PagedApplicationListDto(),
                        "All active regional offices have restricted System Admin access to operational data.");
                }
                filterTenantIds = allowedTenantIds;
            }
        }

        string? effectiveFieldOffice = request.FieldOffice;
        string? effectiveRoleFilter = request.Role;

        // Apply field office scoping & combined multi-stage permission resolution for regular staff members
        // Regional Directors and Administrators retain full regional visibility across all field offices.
        if (!shouldFilterByMine && !isSuperAdmin && resolvedUserId.HasValue)
        {
            bool isAdministrative = _currentUserService.IsAdminClaim ||
                                   AdministrativeIdentityPolicy.IsAdministrativeEmail(resolvedEmail) ||
                                   AdministrativeIdentityPolicy.IsAdministrativeRole(request.Role);

            EDGE.Domain.Entities.TenantMember? currentMembership = null;
            if (filterTenantId.HasValue && filterTenantId.Value != Guid.Empty)
            {
                currentMembership = await _tenantMemberRepository.GetByTenantAndUserAsync(filterTenantId.Value, resolvedUserId.Value, cancellationToken);
            }
            else
            {
                var memberships = await _tenantMemberRepository.GetMembersByUserAsync(resolvedUserId.Value, cancellationToken);
                currentMembership = memberships.FirstOrDefault();
            }

            if (currentMembership?.Role != null &&
                AdministrativeIdentityPolicy.IsAdministrativeRole(currentMembership.Role.Key ?? currentMembership.Role.Name))
            {
                isAdministrative = true;
            }

            if (!isAdministrative)
            {
                var roleKey = currentMembership?.Role?.Key;
                var roleName = currentMembership?.Role?.Name;
                var rolePerms = currentMembership?.Role?.RolePermissions?
                    .Where(rp => !rp.IsDeleted)
                    .Select(rp => rp.PermissionKey)
                    .ToHashSet(StringComparer.OrdinalIgnoreCase) ?? new HashSet<string>(StringComparer.OrdinalIgnoreCase);

                if (rolePerms.Count == 0)
                {
                    var livePerms = await _authService.GetUserPermissionsAsync(cancellationToken);
                    if (livePerms != null)
                    {
                        foreach (var p in livePerms) rolePerms.Add(p);
                    }
                }

                // Multi-stage permission resolution (e.g. a single user granted Evaluator + Accountant + Cashier permissions)
                var hasEvalPerm = rolePerms.Contains(Permissions.EvaluateApplication);
                var hasAccountantPerm = rolePerms.Contains(Permissions.ApproveSoa);
                var hasCashierPerm = rolePerms.Contains(Permissions.CollectPayment) || rolePerms.Contains(Permissions.ReceiptsIssue);
                var grantedStageCount = (hasEvalPerm ? 1 : 0) + (hasAccountantPerm ? 1 : 0) + (hasCashierPerm ? 1 : 0);

                if (grantedStageCount >= 2 ||
                    (grantedStageCount == 1 && !string.IsNullOrWhiteSpace(request.Role) &&
                     ((hasEvalPerm && !EDGE.Application.Applications.Helpers.ApplicationStatusHelper.IsEvaluatorOrSupervisorRole(request.Role)) ||
                      (hasAccountantPerm && !EDGE.Application.Applications.Helpers.ApplicationStatusHelper.IsAccountantRole(request.Role)) ||
                      (hasCashierPerm && !EDGE.Application.Applications.Helpers.ApplicationStatusHelper.IsCashierRole(request.Role)))))
                {
                    effectiveRoleFilter = EDGE.Application.Applications.Helpers.ApplicationStatusHelper
                        .BuildMultiStageRoleToken(hasEvalPerm, hasAccountantPerm, hasCashierPerm) ?? request.Role;
                }

                // Regional-level roles (RD, CEOD, Head of Licensing, Legal) see applications across all field offices in their region (Row 99)
                bool hasCrossFieldOfficeOverride =
                    AdministrativeIdentityPolicy.HasRegionWideFieldOfficeAccess(request.Role) ||
                    AdministrativeIdentityPolicy.HasRegionWideFieldOfficeAccess(roleKey) ||
                    AdministrativeIdentityPolicy.HasRegionWideFieldOfficeAccess(roleName);

                // Cross-Field-Office Cashier/Accountant regional configuration override
                var resolvedTenantForConfig = filterTenantId ?? currentMembership?.TenantId;
                if (!hasCrossFieldOfficeOverride && _regionalConfigurationService != null && resolvedTenantForConfig.HasValue && resolvedTenantForConfig.Value != Guid.Empty)
                {
                    var actsAsCashier =
                        AdministrativeIdentityPolicy.IsCashierRole(roleKey) ||
                        AdministrativeIdentityPolicy.IsCashierRole(roleName) ||
                        hasCashierPerm;
                    var actsAsAccountant =
                        AdministrativeIdentityPolicy.IsAccountantRole(roleKey) ||
                        AdministrativeIdentityPolicy.IsAccountantRole(roleName) ||
                        hasAccountantPerm ||
                        rolePerms.Contains(Permissions.CreateBilling);

                    if (actsAsCashier || actsAsAccountant)
                    {
                        var regionalConfig = await _regionalConfigurationService.GetConfigurationAsync(resolvedTenantForConfig.Value, cancellationToken);
                        if ((actsAsCashier && regionalConfig.AllowCrossFieldOfficeCashier) ||
                            (actsAsAccountant && regionalConfig.AllowCrossFieldOfficeAccountant))
                        {
                            hasCrossFieldOfficeOverride = true;
                        }
                    }
                }

                if (!hasCrossFieldOfficeOverride)
                {
                    if (currentMembership?.FieldOffice != null && !string.IsNullOrWhiteSpace(currentMembership.FieldOffice.Name))
                    {
                        effectiveFieldOffice = currentMembership.FieldOffice.Name;
                    }
                    else if (currentMembership?.FieldOfficeId.HasValue == true && currentMembership.FieldOfficeId.Value != Guid.Empty)
                    {
                        var office = await _fieldOfficeRepository.GetByIdAsync(currentMembership.FieldOfficeId.Value, cancellationToken);
                        if (office != null && !string.IsNullOrWhiteSpace(office.Name))
                        {
                            effectiveFieldOffice = office.Name;
                        }
                    }
                }
            }
        }

        var pagedResult = await _repository.GetPagedApplicationSummaryDtosAsync(
            request.Status,
            request.QueueTab,
            request.Scope,
            filterUserId,
            filterEmail,
            request.PageNumber ?? 1,
            request.PageSize ?? 10,
            request.SearchTerm,
            request.Mode,
            filterTenantId,
            filterTenantIds,
            effectiveFieldOffice,
            request.AssignedTo,
            effectiveRoleFilter,
            cancellationToken);

        return ApiResponse<PagedApplicationListDto>.Success(pagedResult, "User applications retrieved successfully.");
    }

    private static Guid CreateGuidFromString(string input)
    {
        using var md5 = MD5.Create();
        byte[] hash = md5.ComputeHash(Encoding.UTF8.GetBytes(input));
        return new Guid(hash);
    }
}
