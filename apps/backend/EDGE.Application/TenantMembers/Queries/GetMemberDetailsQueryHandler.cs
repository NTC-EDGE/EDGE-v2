using MediatR;
using EDGE.Application.Common.Interfaces;
using EDGE.Application.TenantMembers.DTOs;

namespace EDGE.Application.TenantMembers.Queries;

public class GetMemberDetailsQueryHandler : IRequestHandler<GetMemberDetailsQuery, TenantMemberDto>
{
    private readonly ITenantMemberRepository _memberRepository;

    public GetMemberDetailsQueryHandler(ITenantMemberRepository memberRepository)
    {
        _memberRepository = memberRepository;
    }

    public async Task<TenantMemberDto> Handle(GetMemberDetailsQuery request, CancellationToken cancellationToken)
    {
        var member = await _memberRepository.GetByIdAsync(request.MemberId, cancellationToken);
        if (member == null || member.TenantId != request.TenantId)
        {
            throw new KeyNotFoundException($"Tenant member with ID '{request.MemberId}' was not found in Tenant '{request.TenantId}'.");
        }

        return new TenantMemberDto
        {
            Id = member.Id,
            TenantId = member.TenantId,
            TenantName = member.Tenant?.Name ?? string.Empty,
            UserId = member.UserId,
            UserEmail = member.User?.Email ?? string.Empty,
            UserFirstName = member.User?.FirstName ?? string.Empty,
            UserLastName = member.User?.LastName ?? string.Empty,
            RoleId = member.RoleId,
            RoleKey = member.Role?.Key ?? string.Empty,
            RoleName = member.Role?.Name ?? string.Empty,
            FieldOfficeId = member.FieldOfficeId,
            FieldOfficeName = member.FieldOffice?.Name,
            JobTitle = member.JobTitle,
            Level = member.Level,
            Division = member.Division,
            Position = member.Position,
            Designation = member.Designation,
            IsVacant = member.IsVacant,
            VacatedAt = member.VacatedAt,
            VacatedReason = member.VacatedReason,
            VacatedRemarks = member.VacatedRemarks,
            PreviousOccupantUserId = member.PreviousOccupantUserId,
            PreviousOccupantName = member.PreviousOccupantName,
            PreviousOccupantEmail = member.PreviousOccupantEmail,
            Permissions = member.Role?.RolePermissions?.Select(rp => rp.PermissionKey).ToList() ?? [],
            IsDeleted = member.IsDeleted,
            CreatedAt = member.CreatedAt,
            CreatedBy = member.CreatedBy,
            LastModifiedAt = member.LastModifiedAt,
            LastModifiedBy = member.LastModifiedBy
        };
    }
}
