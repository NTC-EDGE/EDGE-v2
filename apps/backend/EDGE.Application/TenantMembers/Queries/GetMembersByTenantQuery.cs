using MediatR;
using EDGE.Application.TenantMembers.DTOs;

namespace EDGE.Application.TenantMembers.Queries;

public record GetMembersByTenantQuery(
    Guid TenantId,
    bool IncludeVacant = false,
    bool StaffOnly = false) : IRequest<List<TenantMemberDto>>;
