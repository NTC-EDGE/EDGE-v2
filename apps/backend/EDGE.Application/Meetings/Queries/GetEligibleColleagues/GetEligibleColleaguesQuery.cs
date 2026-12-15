using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Helpers;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.TenantMembers.Queries;
using EDGE.Domain.Enums;

namespace EDGE.Application.Meetings.Queries.GetEligibleColleagues;

public record GetEligibleColleaguesQuery(
    ConversationScope Scope = ConversationScope.IntraRegional,
    Guid? TargetTenantId = null,
    Guid? RegionId = null,
    string? Role = null,
    string? Search = null,
    bool ExcludeSelf = true,
    int PageNumber = 1,
    int PageSize = 100
) : IRequest<EligibleColleagueDirectoryResponse>;

public record EligibleColleagueDto(
    Guid UserId,
    string FullName,
    string Email,
    string? AvatarUrl,
    Guid TenantId,
    string TenantName,
    string TenantCode,
    Guid? RegionId,
    string? RegionName,
    Guid RoleId,
    string RoleKey,
    string RoleName,
    string? FieldOfficeName,
    string? Division,
    string? Designation
);

public record DirectoryRoleOptionDto(
    string Key,
    string Name,
    string ShortLabel
);

public record DirectoryRegionOptionDto(
    Guid TenantId,
    string TenantName,
    string TenantCode,
    Guid? RegionId,
    string? RegionName
);

public record EligibleColleagueDirectoryResponse(
    List<EligibleColleagueDto> Items,
    int TotalCount,
    Guid? CallerTenantId,
    List<DirectoryRoleOptionDto> AvailableRoles,
    List<DirectoryRegionOptionDto> AvailableRegions
);

public class GetEligibleColleaguesQueryHandler
    : IRequestHandler<GetEligibleColleaguesQuery, EligibleColleagueDirectoryResponse>
{
    private static readonly List<DirectoryRoleOptionDto> StandardOfficerRoles = new()
    {
        new("accountant", "Accountant", "Accountant"),
        new("cashier", "Cashier", "Cashier"),
        new("regional_director", "Regional Director", "RD"),
        new("evaluator", "Evaluator", "Evaluator"),
        new("chief_of_eod", "Chief of EOD", "Chief of EOD"),
        new("legal", "Legal Officer", "Legal"),
        new("admin", "Administrator", "Admin"),
    };

    private readonly IUserRepository _userRepository;
    private readonly ITenantMemberRepository _tenantMemberRepository;
    private readonly ITenantRepository _tenantRepository;
    private readonly IRoleRepository _roleRepository;
    private readonly ICurrentUserService _currentUserService;

    public GetEligibleColleaguesQueryHandler(
        IUserRepository userRepository,
        ITenantMemberRepository tenantMemberRepository,
        ITenantRepository tenantRepository,
        IRoleRepository roleRepository,
        ICurrentUserService currentUserService)
    {
        _userRepository = userRepository;
        _tenantMemberRepository = tenantMemberRepository;
        _tenantRepository = tenantRepository;
        _roleRepository = roleRepository;
        _currentUserService = currentUserService;
    }

    public async Task<EligibleColleagueDirectoryResponse> Handle(
        GetEligibleColleaguesQuery request,
        CancellationToken cancellationToken)
    {
        var currentUser = await _userRepository.ResolveCurrentUserAsync(_currentUserService, cancellationToken)
            ?? throw new UnauthorizedAccessException("User not authenticated.");

        var callerMemberships = await _tenantMemberRepository.GetMembersByUserAsync(currentUser.Id, cancellationToken);
        if (!TenantParticipantPolicyHelper.IsEligibleInternalOfficer(currentUser, callerMemberships))
        {
            throw new UnauthorizedAccessException(TenantParticipantPolicyHelper.OfficerAccessRequiredMessage);
        }

        var primaryCallerMembership = TenantParticipantPolicyHelper.SelectPrimaryEligibleMembership(callerMemberships)
            ?? TenantParticipantPolicyHelper.SelectPrimaryEligibleMembership(currentUser.TenantMemberships);

        var callerTenantId = primaryCallerMembership?.TenantId;
        var callerEligibleTenantIds = callerMemberships
            .Where(TenantParticipantPolicyHelper.IsEligibleTenantMember)
            .Select(m => m.TenantId)
            .Distinct()
            .ToHashSet();

        if (callerTenantId.HasValue && callerTenantId.Value != Guid.Empty)
        {
            callerEligibleTenantIds.Add(callerTenantId.Value);
        }

        // Enforce Access Scope:
        // - IntraRegional: strictly scoped to caller's active tenant (unless SuperAdmin without tenant assignment).
        // - InterRegional: allows filtering any active regional office or all regions.
        Guid? effectiveTargetTenantId;
        Guid? effectiveRegionId;

        if (request.Scope == ConversationScope.IntraRegional)
        {
            if (callerTenantId.HasValue && callerTenantId.Value != Guid.Empty)
            {
                // Allow selecting one of caller's own tenants if they belong to multiple; otherwise lock to primary
                if (request.TargetTenantId.HasValue && callerEligibleTenantIds.Contains(request.TargetTenantId.Value))
                {
                    effectiveTargetTenantId = request.TargetTenantId.Value;
                }
                else
                {
                    effectiveTargetTenantId = callerTenantId.Value;
                }
                effectiveRegionId = null;
            }
            else
            {
                // SuperAdmin without a tenant assignment
                effectiveTargetTenantId = request.TargetTenantId;
                effectiveRegionId = request.RegionId;
            }
        }
        else
        {
            effectiveTargetTenantId = request.TargetTenantId.HasValue && request.TargetTenantId.Value != Guid.Empty
                ? request.TargetTenantId
                : null;
            effectiveRegionId = request.RegionId.HasValue && request.RegionId.Value != Guid.Empty
                ? request.RegionId
                : null;
        }

        var allTenants = await _tenantRepository.GetAllAsync(cancellationToken);
        var activeTenants = allTenants
            .Where(t => t.IsActive && !t.IsDeleted)
            .OrderBy(t => IsNcrTenant(t.Code, t.Name) ? 0 : 1)
            .ThenBy(t => t.Code ?? string.Empty, StringComparer.OrdinalIgnoreCase)
            .ThenBy(t => t.Name ?? string.Empty, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var availableRegions = (request.Scope == ConversationScope.IntraRegional && callerEligibleTenantIds.Count > 0
                ? activeTenants.Where(t => callerEligibleTenantIds.Contains(t.Id))
                : activeTenants)
            .Select(t => new DirectoryRegionOptionDto(
                t.Id,
                t.Name ?? string.Empty,
                t.Code ?? string.Empty,
                t.RegionId,
                t.Region?.Name))
            .ToList();

        var activeTenantIdSet = activeTenants.Select(t => t.Id).ToHashSet();
        var allRoles = await _roleRepository.GetAllAsync(cancellationToken);
        var availableRoles = BuildAvailableRoles(allRoles, activeTenantIdSet, request.Scope, effectiveTargetTenantId);

        var (memberships, totalCount) = await _userRepository.GetEligibleColleagueMembershipsAsync(
            targetTenantId: effectiveTargetTenantId,
            regionId: effectiveRegionId,
            roleFilter: request.Role,
            searchTerm: request.Search,
            excludeUserId: request.ExcludeSelf ? currentUser.Id : null,
            preferredTenantId: callerTenantId,
            pageNumber: request.PageNumber,
            pageSize: request.PageSize,
            cancellationToken: cancellationToken);

        var items = memberships
            .Where(m => m.User != null && m.Role != null && m.Tenant != null)
            .Select(m => new EligibleColleagueDto(
                UserId: m.UserId ?? m.User!.Id,
                FullName: $"{m.User!.FirstName} {m.User.LastName}".Trim(),
                Email: m.User.Email ?? string.Empty,
                AvatarUrl: m.User.ProfilePicture,
                TenantId: m.TenantId,
                TenantName: m.Tenant!.Name ?? string.Empty,
                TenantCode: m.Tenant.Code ?? string.Empty,
                RegionId: m.Tenant.RegionId,
                RegionName: m.Tenant.Region?.Name,
                RoleId: m.RoleId,
                RoleKey: m.Role!.Key ?? string.Empty,
                RoleName: m.Role.Name ?? string.Empty,
                FieldOfficeName: m.FieldOffice?.Name,
                Division: m.Division,
                Designation: m.Designation))
            .ToList();

        return new EligibleColleagueDirectoryResponse(
            Items: items,
            TotalCount: totalCount,
            CallerTenantId: callerTenantId,
            AvailableRoles: availableRoles,
            AvailableRegions: availableRegions);
    }

    private static bool IsNcrTenant(string? code, string? name)
    {
        return string.Equals(code, "NCR", StringComparison.OrdinalIgnoreCase)
            || (!string.IsNullOrWhiteSpace(name) && name.Contains("NCR", StringComparison.OrdinalIgnoreCase));
    }

    private static List<DirectoryRoleOptionDto> BuildAvailableRoles(
        List<Domain.Entities.Role> dbRoles,
        HashSet<Guid> activeTenantIds,
        ConversationScope scope,
        Guid? effectiveTargetTenantId)
    {
        var result = new List<DirectoryRoleOptionDto>(StandardOfficerRoles);
        var seenKeys = new HashSet<string>(
            StandardOfficerRoles.Select(r => NormalizeRoleKey(r.Key)),
            StringComparer.OrdinalIgnoreCase);

        foreach (var role in dbRoles)
        {
            if (role.IsDeleted || role.IsSystemRole) continue;
            if (string.IsNullOrWhiteSpace(role.Key) || string.IsNullOrWhiteSpace(role.Name)) continue;
            if (role.Key.Equals("superadmin", StringComparison.OrdinalIgnoreCase) ||
                role.Name.Contains("super admin", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }
            if (GetMembersByTenantQueryHandler.IsExcludedNonEmployeeRole(role.Key, role.Name)) continue;

            // Include shared roles (TenantId == null) or custom roles belonging to active scoped tenant(s)
            if (role.TenantId.HasValue && role.TenantId.Value != Guid.Empty)
            {
                if (!activeTenantIds.Contains(role.TenantId.Value)) continue;
                if (effectiveTargetTenantId.HasValue && effectiveTargetTenantId.Value != Guid.Empty &&
                    role.TenantId.Value != effectiveTargetTenantId.Value)
                {
                    continue;
                }
                if (scope == ConversationScope.IntraRegional &&
                    (!effectiveTargetTenantId.HasValue || role.TenantId.Value != effectiveTargetTenantId.Value))
                {
                    continue;
                }
            }

            var normalizedKey = NormalizeRoleKey(role.Key);
            if (seenKeys.Add(normalizedKey))
            {
                result.Add(new DirectoryRoleOptionDto(
                    Key: role.Key.Trim(),
                    Name: role.Name.Trim(),
                    ShortLabel: role.Name.Trim()));
            }
        }

        return result;
    }

    private static string NormalizeRoleKey(string key) =>
        key.Trim().ToLowerInvariant().Replace(" ", "_").Replace("-", "_");
}
