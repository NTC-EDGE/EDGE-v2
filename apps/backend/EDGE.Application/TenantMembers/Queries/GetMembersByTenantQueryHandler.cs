using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.TenantMembers.DTOs;

namespace EDGE.Application.TenantMembers.Queries;

public class GetMembersByTenantQueryHandler : IRequestHandler<GetMembersByTenantQuery, List<TenantMemberDto>>
{
    private static readonly HashSet<string> ExcludedNonEmployeeRoleTokens = new(StringComparer.OrdinalIgnoreCase)
    {
        "client",
        "applicant",
        "standard_user",
        "standarduser",
        "customer",
        "public",
        "guest",
        "external",
    };

    private readonly ITenantRepository _tenantRepository;
    private readonly ITenantMemberRepository _memberRepository;
    private readonly IUserTransactionCheckRepository? _userTransactionCheckRepository;

    public GetMembersByTenantQueryHandler(
        ITenantRepository tenantRepository,
        ITenantMemberRepository memberRepository,
        IUserTransactionCheckRepository? userTransactionCheckRepository = null)
    {
        _tenantRepository = tenantRepository;
        _memberRepository = memberRepository;
        _userTransactionCheckRepository = userTransactionCheckRepository;
    }

    public static bool IsExcludedNonEmployeeRole(string? roleKey, string? roleName)
    {
        var keyNorm = NormalizeRoleToken(roleKey);
        var nameNorm = NormalizeRoleToken(roleName);

        if (string.IsNullOrEmpty(keyNorm) && string.IsNullOrEmpty(nameNorm))
        {
            return true;
        }

        if (ExcludedNonEmployeeRoleTokens.Contains(keyNorm) || ExcludedNonEmployeeRoleTokens.Contains(nameNorm))
        {
            return true;
        }

        return keyNorm.Contains("client", StringComparison.OrdinalIgnoreCase)
            || keyNorm.Contains("applicant", StringComparison.OrdinalIgnoreCase)
            || nameNorm.Contains("client", StringComparison.OrdinalIgnoreCase)
            || nameNorm.Contains("applicant", StringComparison.OrdinalIgnoreCase);
    }

    private static string NormalizeRoleToken(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
        return raw.Trim().ToLowerInvariant().Replace("-", "_").Replace(" ", "_");
    }

    public async Task<List<TenantMemberDto>> Handle(GetMembersByTenantQuery request, CancellationToken cancellationToken)
    {
        var tenant = await _tenantRepository.GetByIdAsync(request.TenantId, cancellationToken);
        if (tenant == null)
        {
            throw new KeyNotFoundException($"Tenant with ID '{request.TenantId}' was not found.");
        }

        var members = await _memberRepository.GetMembersByTenantAsync(
            request.TenantId,
            includeVacant: request.StaffOnly ? false : request.IncludeVacant,
            cancellationToken);

        IEnumerable<EDGE.Domain.Entities.TenantMember> filteredMembers = members;
        if (request.StaffOnly)
        {
            var seenUserIds = new HashSet<Guid>();
            filteredMembers = members.Where(m =>
            {
                if (m.TenantId != request.TenantId) return false;
                if (m.IsDeleted || m.IsVacant) return false;
                if (!m.UserId.HasValue || m.UserId.Value == Guid.Empty) return false;
                if (m.User == null || m.User.IsDeleted) return false;
                if (m.Role == null || m.Role.IsDeleted) return false;
                if (IsExcludedNonEmployeeRole(m.Role.Key, m.Role.Name)) return false;
                return seenUserIds.Add(m.UserId.Value);
            });
        }

        var materialisedMembers = filteredMembers.ToList();
        var occupiedUserIds = materialisedMembers
            .Where(m => m.UserId.HasValue && m.UserId.Value != Guid.Empty)
            .Select(m => m.UserId!.Value)
            .Distinct()
            .ToList();

        var userIdsWithTransactions = _userTransactionCheckRepository != null && occupiedUserIds.Count > 0
            ? await _userTransactionCheckRepository.GetUserIdsWithTransactionsAsync(occupiedUserIds, cancellationToken)
            : new HashSet<Guid>();

        return materialisedMembers.Select(m => new TenantMemberDto
        {
            Id = m.Id,
            TenantId = m.TenantId,
            TenantName = tenant.Name,
            UserId = m.UserId,
            UserEmail = m.User?.Email ?? string.Empty,
            UserFirstName = m.User?.FirstName ?? string.Empty,
            UserLastName = m.User?.LastName ?? string.Empty,
            UserMiddleName = m.User?.MiddleName,
            UserSuffix = m.User?.Suffix,
            UserContactNumber = m.User?.ContactNumber,
            UserESignature = m.User?.ESignature,
            RoleId = m.RoleId,
            RoleKey = m.Role?.Key ?? string.Empty,
            RoleName = m.Role?.Name ?? string.Empty,
            FieldOfficeId = m.FieldOfficeId,
            FieldOfficeName = m.FieldOffice?.Name,
            JobTitle = m.JobTitle,
            Level = m.Level,
            Division = m.Division,
            Position = m.Position,
            Designation = m.Designation,
            IsVacant = m.IsVacant,
            VacatedAt = m.VacatedAt,
            VacatedReason = m.VacatedReason,
            VacatedRemarks = m.VacatedRemarks,
            PreviousOccupantUserId = m.PreviousOccupantUserId,
            PreviousOccupantName = m.PreviousOccupantName,
            PreviousOccupantEmail = m.PreviousOccupantEmail,
            Permissions = m.Role?.RolePermissions?.Select(rp => rp.PermissionKey).ToList() ?? [],
            HasTransactions = m.UserId.HasValue && userIdsWithTransactions.Contains(m.UserId.Value),
            IsDeleted = m.IsDeleted,
            CreatedAt = m.CreatedAt,
            CreatedBy = m.CreatedBy,
            LastModifiedAt = m.LastModifiedAt,
            LastModifiedBy = m.LastModifiedBy
        }).ToList();
    }
}
